#include "AethqorinBridgeModule.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Editor.h"
#include "Editor/EditorEngine.h"
#include "Engine/Selection.h"
#include "Engine/World.h"
#include "Engine/Blueprint.h"
#include "EngineUtils.h"
#include "GameFramework/Actor.h"
#include "Modules/ModuleManager.h"
#include "HAL/PlatformMisc.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Containers/StringConv.h"

#if PLATFORM_WINDOWS
#include "Windows/AllowWindowsPlatformTypes.h"
#include <Windows.h>
#include <wincrypt.h>
#include "Windows/HideWindowsPlatformTypes.h"
#endif

IMPLEMENT_MODULE(FAethqorinBridgeModule, AethqorinBridge)

void FAethqorinBridgeModule::StartupModule()
{
    UE_LOG(LogTemp, Display, TEXT("[AETHQORIN] Bridge module started."));

    if (LoadBridgeCredential())
    {
        UE_LOG(LogTemp, Display, TEXT("[AETHQORIN] Protected bridge credential loaded."));
        PollHandle = FTSTicker::GetCoreTicker().AddTicker(
            FTickerDelegate::CreateRaw(this, &FAethqorinBridgeModule::PollBridge),
            1.0f
        );
    }
    else
    {
        UE_LOG(LogTemp, Warning, TEXT("[AETHQORIN] Protected bridge credential could not be loaded."));
    }
}

void FAethqorinBridgeModule::ShutdownModule()
{
    if (PollHandle.IsValid())
    {
        FTSTicker::GetCoreTicker().RemoveTicker(PollHandle);
        PollHandle.Reset();
    }

    bPollInFlight = false;
    BridgeCredential.Empty();
    UE_LOG(LogTemp, Display, TEXT("[AETHQORIN] Bridge module stopped."));
}

bool FAethqorinBridgeModule::PollBridge(float DeltaTime)
{
    if (bPollInFlight || BridgeCredential.IsEmpty())
    {
        return true;
    }

    bPollInFlight = true;

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(TEXT("http://127.0.0.1:4000/v1/unreal/bridge/poll"));
    Request->SetVerb(TEXT("POST"));
    Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Request->SetHeader(TEXT("x-aethqorin-bridge-key"), BridgeCredential);
    Request->SetContentAsString(TEXT("{}"));
    Request->OnProcessRequestComplete().BindRaw(this, &FAethqorinBridgeModule::HandlePollResponse);

    if (!Request->ProcessRequest())
    {
        bPollInFlight = false;
    }

    return true;
}

void FAethqorinBridgeModule::HandlePollResponse(
    TSharedPtr<IHttpRequest> Request,
    TSharedPtr<IHttpResponse> Response,
    bool bSucceeded
)
{
    if (!bSucceeded || !Response.IsValid() || Response->GetResponseCode() != 200)
    {
        bPollInFlight = false;
        return;
    }

    TSharedPtr<FJsonObject> Root;
    const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Response->GetContentAsString());
    if (!FJsonSerializer::Deserialize(Reader, Root) || !Root.IsValid())
    {
        bPollInFlight = false;
        return;
    }

    const TSharedPtr<FJsonObject>* Data = nullptr;
    if (!Root->TryGetObjectField(TEXT("data"), Data) || Data == nullptr || !Data->IsValid())
    {
        bPollInFlight = false;
        return;
    }

    const TSharedPtr<FJsonObject>* Claim = nullptr;
    if (!(*Data)->TryGetObjectField(TEXT("claim"), Claim) || Claim == nullptr || !Claim->IsValid())
    {
        bPollInFlight = false;
        return;
    }

    FString Id;
    FString ClaimToken;
    FString Scope;
    FString Query;
    if (!(*Claim)->TryGetStringField(TEXT("id"), Id) ||
        !(*Claim)->TryGetStringField(TEXT("claimToken"), ClaimToken) ||
        !(*Claim)->TryGetStringField(TEXT("scope"), Scope))
    {
        bPollInFlight = false;
        return;
    }

    (*Claim)->TryGetStringField(TEXT("query"), Query);

    FString Text = BuildInspectionResult(Scope, Query);
    if (Text.TrimStartAndEnd().IsEmpty())
    {
        Text = TEXT("Unreal inspection returned no result.");
    }
    if (Text.Len() > 48000)
    {
        Text = Text.Left(48000);
    }

    CompleteClaim(Id, ClaimToken, Text);
}

void FAethqorinBridgeModule::CompleteClaim(const FString& Id, const FString& ClaimToken, const FString& Text)
{
    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("id"), Id);
    Body->SetStringField(TEXT("claimToken"), ClaimToken);
    Body->SetStringField(TEXT("text"), Text);

    FString Payload;
    const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&Payload);
    FJsonSerializer::Serialize(Body, Writer);

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(TEXT("http://127.0.0.1:4000/v1/unreal/bridge/complete"));
    Request->SetVerb(TEXT("POST"));
    Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Request->SetHeader(TEXT("x-aethqorin-bridge-key"), BridgeCredential);
    Request->SetContentAsString(Payload);
    Request->OnProcessRequestComplete().BindLambda(
        [this](FHttpRequestPtr, FHttpResponsePtr, bool)
        {
            bPollInFlight = false;
        }
    );

    if (!Request->ProcessRequest())
    {
        bPollInFlight = false;
    }
}

// Read-only inspection of the current Unreal Editor state.
// Query filters the current selection; it never triggers a project-wide search.
FString FAethqorinBridgeModule::BuildInspectionResult(
    const FString& Scope,
    const FString& Query
) const
{
    if (!GEditor)
    {
        return TEXT("Editor unavailable: GEditor is null.");
    }

    UWorld* World = GEditor->GetEditorWorldContext().World();

    auto MatchesQuery = [&Query](const UObject* Object) -> bool
    {
        return Query.IsEmpty() ||
            (Object && Object->GetName().Contains(Query, ESearchCase::IgnoreCase));
    };

    if (Scope == TEXT("editor_status"))
    {
        FString Result = TEXT("Unreal Editor status\n");
        Result += FString::Printf(TEXT("Editor available: yes\n"));
        Result += FString::Printf(
            TEXT("World: %s\n"),
            World ? *World->GetName() : TEXT("none")
        );
        Result += FString::Printf(
            TEXT("World path: %s\n"),
            World ? *World->GetPathName() : TEXT("none")
        );
        Result += FString::Printf(
            TEXT("Play session: %s"),
            GEditor->PlayWorld ? TEXT("active") : TEXT("inactive")
        );
        return Result;
    }

    if (Scope == TEXT("world_summary"))
    {
        if (!World)
        {
            return TEXT("No editor world is currently available.");
        }

        int32 ActorCount = 0;
        TMap<FString, int32> ClassCounts;

        for (TActorIterator<AActor> It(World); It; ++It)
        {
            const AActor* Actor = *It;
            if (!Actor)
            {
                continue;
            }

            ++ActorCount;
            const FString ClassName = Actor->GetClass()->GetName();
            ClassCounts.FindOrAdd(ClassName)++;
        }

        FString Result = FString::Printf(
            TEXT("World: %s\nActor count: %d\n"),
            *World->GetName(),
            ActorCount
        );

        for (const TPair<FString, int32>& Pair : ClassCounts)
        {
            Result += FString::Printf(
                TEXT("%s: %d\n"),
                *Pair.Key,
                Pair.Value
            );
        }

        return Result;
    }

    if (Scope == TEXT("selection") ||
        Scope == TEXT("selected_actor") ||
        Scope == TEXT("selected_asset") ||
        Scope == TEXT("blueprint_summary"))
    {
        FString Result;
        int32 MatchCount = 0;

        if (Scope == TEXT("selection") || Scope == TEXT("selected_actor"))
        {
            USelection* Selection = GEditor->GetSelectedActors();
            TArray<UObject*> SelectedObjects;

            if (Selection)
            {
                Selection->GetSelectedObjects(SelectedObjects);
            }

            for (UObject* Object : SelectedObjects)
            {
                AActor* Actor = Cast<AActor>(Object);
                if (!Actor || !MatchesQuery(Actor))
                {
                    continue;
                }

                ++MatchCount;
                Result += FString::Printf(
                    TEXT("Actor: %s\nClass: %s\nLocation: %s\nRotation: %s\nPath: %s\n\n"),
                    *Actor->GetName(),
                    *Actor->GetClass()->GetName(),
                    *Actor->GetActorLocation().ToString(),
                    *Actor->GetActorRotation().ToString(),
                    *Actor->GetPathName()
                );
            }

            if (MatchCount == 0)
            {
                return Query.IsEmpty()
                    ? TEXT("No actors are currently selected.")
                    : TEXT("No currently selected actors match the query.");
            }

            return FString::Printf(
                TEXT("Selected actors: %d\n\n%s"),
                MatchCount,
                *Result
            );
        }

        USelection* Selection = GEditor->GetSelectedObjects();
        TArray<UObject*> SelectedObjects;

        if (Selection)
        {
            Selection->GetSelectedObjects(SelectedObjects);
        }

        for (UObject* Object : SelectedObjects)
        {
            if (!Object || !MatchesQuery(Object))
            {
                continue;
            }

            if (Scope == TEXT("blueprint_summary"))
            {
                UBlueprint* Blueprint = Cast<UBlueprint>(Object);
                if (!Blueprint)
                {
                    continue;
                }

                ++MatchCount;
                Result += FString::Printf(
                    TEXT("Blueprint: %s\nPath: %s\nParent class: %s\nGenerated class: %s\n"),
                    *Blueprint->GetName(),
                    *Blueprint->GetPathName(),
                    Blueprint->ParentClass
                        ? *Blueprint->ParentClass->GetName()
                        : TEXT("none"),
                    Blueprint->GeneratedClass
                        ? *Blueprint->GeneratedClass->GetName()
                        : TEXT("none")
                );
            }
            else
            {
                ++MatchCount;
                Result += FString::Printf(
                    TEXT("Asset/object: %s\nClass: %s\nPath: %s\n\n"),
                    *Object->GetName(),
                    *Object->GetClass()->GetName(),
                    *Object->GetPathName()
                );
            }
        }

        if (MatchCount == 0)
        {
            if (Scope == TEXT("blueprint_summary"))
            {
                return TEXT("No matching Blueprint is currently selected.");
            }

            return Query.IsEmpty()
                ? TEXT("No assets or objects are currently selected.")
                : TEXT("No currently selected assets or objects match the query.");
        }

        return FString::Printf(
            TEXT("Matching selected objects: %d\n\n%s"),
            MatchCount,
            *Result
        );
    }

    return TEXT("Unsupported Unreal inspection scope.");
}

bool FAethqorinBridgeModule::LoadBridgeCredential()
{
#if PLATFORM_WINDOWS
    const FString LocalAppData = FPlatformMisc::GetEnvironmentVariable(TEXT("LOCALAPPDATA"));

    if (LocalAppData.IsEmpty())
    {
        return false;
    }

    const FString CredentialPath = FPaths::Combine(
        LocalAppData,
        TEXT("TRHAI"),
        TEXT("unreal-bridge.dpapi")
    );

    TArray<uint8> EncryptedBytes;

    if (!FFileHelper::LoadFileToArray(EncryptedBytes, *CredentialPath) ||
        EncryptedBytes.IsEmpty() ||
        EncryptedBytes.Num() > MAXDWORD)
    {
        return false;
    }

    DATA_BLOB InputBlob = {};
    InputBlob.cbData = static_cast<DWORD>(EncryptedBytes.Num());
    InputBlob.pbData = EncryptedBytes.GetData();

    DATA_BLOB OutputBlob = {};

    const BOOL bDecrypted = CryptUnprotectData(
        &InputBlob,
        nullptr,
        nullptr,
        nullptr,
        nullptr,
        CRYPTPROTECT_UI_FORBIDDEN,
        &OutputBlob
    );

    if (!bDecrypted || OutputBlob.pbData == nullptr)
    {
        return false;
    }

    bool bValidCredential = false;

    if (OutputBlob.cbData <= MAX_int32)
    {
        FUTF8ToTCHAR Converted(
            reinterpret_cast<const ANSICHAR*>(OutputBlob.pbData),
            static_cast<int32>(OutputBlob.cbData)
        );

        FString Candidate(Converted.Length(), Converted.Get());

        bValidCredential = Candidate.Len() == 43;

        for (const TCHAR Character : Candidate)
        {
            const bool bAllowed =
                (Character >= TEXT('A') && Character <= TEXT('Z')) ||
                (Character >= TEXT('a') && Character <= TEXT('z')) ||
                (Character >= TEXT('0') && Character <= TEXT('9')) ||
                Character == TEXT('_') ||
                Character == TEXT('-');

            if (!bAllowed)
            {
                bValidCredential = false;
                break;
            }
        }

        if (bValidCredential)
        {
            BridgeCredential = MoveTemp(Candidate);
        }
    }

    FMemory::Memzero(OutputBlob.pbData, OutputBlob.cbData);
    LocalFree(OutputBlob.pbData);

    return bValidCredential;
#else
    return false;
#endif
}
