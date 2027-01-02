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
#include "Editor/Transactor.h"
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
#include "AssetRegistry/AssetRegistryModule.h"
#include "Camera/CameraActor.h"
#include "Engine/DirectionalLight.h"
#include "Engine/PointLight.h"
#include "Engine/SpotLight.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Character.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerStart.h"
#include "Kismet2/KismetEditorUtilities.h"
#include "Misc/PackageName.h"
#include "ScopedTransaction.h"
#include "Subsystems/EditorActorSubsystem.h"
#include "UObject/Package.h"

#if PLATFORM_WINDOWS
#include "Windows/AllowWindowsPlatformTypes.h"
#include <Windows.h>
#include <wincrypt.h>
#include "Windows/HideWindowsPlatformTypes.h"
#endif

IMPLEMENT_MODULE(FAethqorinBridgeModule, AethqorinBridge)

#define LOCTEXT_NAMESPACE "AethqorinBridge"

namespace
{
    // What the app put in a level carries this tag, and only that can be removed by it.
    const FName AethqorinTag(TEXT("AETHQORIN"));

    /**
     * The installed app, on port 4000 with its own credential file. A test copy uses another port
     * and another file: both must be named, so the real credential is never sent anywhere else.
     */
    void BridgeTarget(FString& OutBase, FString& OutCredentialPath)
    {
        const FString Port = FPlatformMisc::GetEnvironmentVariable(TEXT("AETHQORIN_BRIDGE_PORT"));
        const FString Credential = FPlatformMisc::GetEnvironmentVariable(TEXT("AETHQORIN_BRIDGE_CREDENTIAL"));
        const int32 Number = FCString::Atoi(*Port);
        if (Port.IsNumeric() && Number >= 1024 && Number <= 65535 && !Credential.IsEmpty())
        {
            OutBase = FString::Printf(TEXT("http://127.0.0.1:%d"), Number);
            OutCredentialPath = Credential;
            return;
        }
        OutBase = TEXT("http://127.0.0.1:4000");
        const FString LocalAppData = FPlatformMisc::GetEnvironmentVariable(TEXT("LOCALAPPDATA"));
        OutCredentialPath = LocalAppData.IsEmpty() ? FString() : FPaths::Combine(LocalAppData, TEXT("TRHAI"), TEXT("unreal-bridge.dpapi"));
    }

    FString BridgeUrl(const TCHAR* Path)
    {
        FString Base;
        FString Ignored;
        BridgeTarget(Base, Ignored);
        return Base + Path;
    }

    AActor* FindByName(UWorld* World, const FString& Name)
    {
        for (TActorIterator<AActor> It(World); It; ++It)
        {
            if (It->GetActorLabel().Equals(Name, ESearchCase::IgnoreCase) || It->GetName().Equals(Name, ESearchCase::IgnoreCase))
            {
                return *It;
            }
        }
        return nullptr;
    }
}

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

    // Reading and changing have their own queues; one is asked each second, in turn.
    bAskForChange = !bAskForChange;
    if (bAskForChange)
    {
        TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Ask = FHttpModule::Get().CreateRequest();
        Ask->SetURL(BridgeUrl(TEXT("/v1/unreal/changes/poll")));
        Ask->SetVerb(TEXT("POST"));
        Ask->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
        Ask->SetHeader(TEXT("x-aethqorin-bridge-key"), BridgeCredential);
        Ask->SetContentAsString(TEXT("{}"));
        Ask->OnProcessRequestComplete().BindRaw(this, &FAethqorinBridgeModule::HandleChangeResponse);
        if (!Ask->ProcessRequest())
        {
            bPollInFlight = false;
        }
        return true;
    }

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(BridgeUrl(TEXT("/v1/unreal/bridge/poll")));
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
    Request->SetURL(BridgeUrl(TEXT("/v1/unreal/bridge/complete")));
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

void FAethqorinBridgeModule::HandleChangeResponse(
    TSharedPtr<IHttpRequest> Request,
    TSharedPtr<IHttpResponse> Response,
    bool bSucceeded
)
{
    TSharedPtr<FJsonObject> Root;
    const TSharedPtr<FJsonObject>* Data = nullptr;
    const TSharedPtr<FJsonObject>* Change = nullptr;
    FString Id;
    FString ClaimToken;
    if (!bSucceeded || !Response.IsValid() || Response->GetResponseCode() != 200 ||
        !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Response->GetContentAsString()), Root) || !Root.IsValid() ||
        !Root->TryGetObjectField(TEXT("data"), Data) || !(*Data)->TryGetObjectField(TEXT("change"), Change) ||
        !(*Change)->TryGetStringField(TEXT("id"), Id) || !(*Change)->TryGetStringField(TEXT("claimToken"), ClaimToken))
    {
        bPollInFlight = false;
        return;
    }

    bool bOk = false;
    const FString Text = ApplyChange(**Change, bOk);

    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("id"), Id);
    Body->SetStringField(TEXT("claimToken"), ClaimToken);
    Body->SetBoolField(TEXT("ok"), bOk);
    Body->SetStringField(TEXT("text"), Text);
    FString Payload;
    FJsonSerializer::Serialize(Body, TJsonWriterFactory<>::Create(&Payload));

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Done = FHttpModule::Get().CreateRequest();
    Done->SetURL(BridgeUrl(TEXT("/v1/unreal/changes/complete")));
    Done->SetVerb(TEXT("POST"));
    Done->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Done->SetHeader(TEXT("x-aethqorin-bridge-key"), BridgeCredential);
    Done->SetContentAsString(Payload);
    Done->OnProcessRequestComplete().BindLambda([this](FHttpRequestPtr, FHttpResponsePtr, bool) { bPollInFlight = false; });
    if (!Done->ProcessRequest())
    {
        bPollInFlight = false;
    }
}

// One change, inside an editor transaction so Ctrl+Z undoes it. Nothing is saved to disk here.
FString FAethqorinBridgeModule::ApplyChange(const FJsonObject& Change, bool& bOk) const
{
    bOk = false;
    if (!GEditor)
    {
        return TEXT("The editor is not ready. Nothing was changed.");
    }
    if (GEditor->PlayWorld)
    {
        return TEXT("A play session is running. Stop it, then ask again. Nothing was changed.");
    }
    UWorld* World = GEditor->GetEditorWorldContext().World();
    UEditorActorSubsystem* Actors = GEditor->GetEditorSubsystem<UEditorActorSubsystem>();
    if (!World || !Actors)
    {
        return TEXT("No level is open. Nothing was changed.");
    }

    FString Action;
    FString Name;
    Change.TryGetStringField(TEXT("action"), Action);
    Change.TryGetStringField(TEXT("name"), Name);

    // The same undo as Ctrl+Z, and only when the last thing on the editor's list is the app's own.
    if (Action == TEXT("undo"))
    {
        if (!GEditor->Trans || !GEditor->Trans->CanUndo())
        {
            return TEXT("There is nothing to undo in the editor. Nothing was changed.");
        }
        const FString Last = GEditor->Trans->GetUndoContext(false).Title.ToString();
        if (!Last.StartsWith(TEXT("AETHQORIN")))
        {
            return TEXT("The last thing done in the editor was not mine, so I left it. Use Ctrl+Z there if you mean to undo it.");
        }
        bOk = GEditor->UndoTransaction();
        return bOk
            ? FString(TEXT("Undone. The level is not saved."))
            : FString(TEXT("Unreal would not undo it. Nothing was changed."));
    }

    FVector Location = FVector::ZeroVector;
    const TArray<TSharedPtr<FJsonValue>>* At = nullptr;
    const bool bHasAt = Change.TryGetArrayField(TEXT("at"), At) && At != nullptr && At->Num() == 3;
    if (bHasAt)
    {
        Location = FVector((*At)[0]->AsNumber(), (*At)[1]->AsNumber(), (*At)[2]->AsNumber());
    }

    if (Action == TEXT("add"))
    {
        FString Item;
        Change.TryGetStringField(TEXT("item"), Item);
        if (!Name.IsEmpty() && FindByName(World, Name))
        {
            return FString::Printf(TEXT("There is already something called %s in the level. Nothing was changed."), *Name);
        }
        const FScopedTransaction Transaction(LOCTEXT("Add", "AETHQORIN: add to the level"));
        AActor* Added = nullptr;
        const TCHAR* Shape =
            Item == TEXT("cube") ? TEXT("/Engine/BasicShapes/Cube.Cube") :
            Item == TEXT("sphere") ? TEXT("/Engine/BasicShapes/Sphere.Sphere") :
            Item == TEXT("cylinder") ? TEXT("/Engine/BasicShapes/Cylinder.Cylinder") :
            Item == TEXT("cone") ? TEXT("/Engine/BasicShapes/Cone.Cone") :
            Item == TEXT("plane") ? TEXT("/Engine/BasicShapes/Plane.Plane") : nullptr;
        if (Shape)
        {
            UStaticMesh* Mesh = LoadObject<UStaticMesh>(nullptr, Shape);
            Added = Mesh ? Actors->SpawnActorFromObject(Mesh, Location) : nullptr;
        }
        else
        {
            UClass* Class =
                Item == TEXT("point_light") ? APointLight::StaticClass() :
                Item == TEXT("spot_light") ? ASpotLight::StaticClass() :
                Item == TEXT("directional_light") ? ADirectionalLight::StaticClass() :
                Item == TEXT("player_start") ? APlayerStart::StaticClass() :
                Item == TEXT("camera") ? ACameraActor::StaticClass() : nullptr;
            Added = Class ? Actors->SpawnActorFromClass(Class, Location) : nullptr;
        }
        if (!Added)
        {
            return TEXT("Unreal could not add that. Nothing was changed.");
        }
        Added->Modify();
        Added->Tags.AddUnique(AethqorinTag);
        if (!Name.IsEmpty())
        {
            Added->SetActorLabel(Name);
        }
        World->MarkPackageDirty();
        bOk = true;
        return FString::Printf(TEXT("Added %s to %s at %.0f, %.0f, %.0f. Ctrl+Z in the editor undoes it. The level is not saved."),
            *Added->GetActorLabel(), *World->GetName(), Location.X, Location.Y, Location.Z);
    }

    if (Action == TEXT("move") || Action == TEXT("remove"))
    {
        AActor* Found = FindByName(World, Name);
        if (!Found)
        {
            return FString::Printf(TEXT("Nothing called %s is in the level %s. Nothing was changed."), *Name, *World->GetName());
        }
        const FString Label = Found->GetActorLabel();
        if (Action == TEXT("move"))
        {
            if (!bHasAt)
            {
                return TEXT("No place to move it to was given. Nothing was changed.");
            }
            const FScopedTransaction Transaction(LOCTEXT("Move", "AETHQORIN: move"));
            Found->Modify();
            Found->SetActorLocation(Location);
            Found->PostEditMove(true);
            bOk = true;
            const FVector Now = Found->GetActorLocation();
            return FString::Printf(TEXT("Moved %s to %.0f, %.0f, %.0f. Ctrl+Z in the editor undoes it. The level is not saved."), *Label, Now.X, Now.Y, Now.Z);
        }
        if (!Found->ActorHasTag(AethqorinTag))
        {
            return FString::Printf(TEXT("%s was not added by AETHQORIN, so it was left where it is. Delete it in the editor yourself if you mean to."), *Label);
        }
        const FScopedTransaction Transaction(LOCTEXT("Remove", "AETHQORIN: remove"));
        bOk = Actors->DestroyActor(Found);
        return bOk
            ? FString::Printf(TEXT("Removed %s. Ctrl+Z in the editor brings it back. The level is not saved."), *Label)
            : FString::Printf(TEXT("Unreal would not remove %s. Nothing was changed."), *Label);
    }

    if (Action == TEXT("blueprint"))
    {
        FString Parent;
        Change.TryGetStringField(TEXT("parent"), Parent);
        UClass* Class =
            Parent == TEXT("pawn") ? APawn::StaticClass() :
            Parent == TEXT("character") ? ACharacter::StaticClass() :
            Parent == TEXT("game_mode") ? AGameModeBase::StaticClass() : AActor::StaticClass();
        const FString PackageName = FString::Printf(TEXT("/Game/AETHQORIN/%s"), *Name);
        if (Name.IsEmpty() || !FPackageName::IsValidLongPackageName(PackageName))
        {
            return TEXT("That is not a name a Blueprint can have. Nothing was changed.");
        }
        if (FPackageName::DoesPackageExist(PackageName) || FindPackage(nullptr, *PackageName))
        {
            return FString::Printf(TEXT("There is already something at Content/AETHQORIN/%s. Nothing was changed."), *Name);
        }
        UPackage* Package = CreatePackage(*PackageName);
        UBlueprint* Blueprint = FKismetEditorUtilities::CreateBlueprint(
            Class, Package, FName(*Name), BPTYPE_Normal, UBlueprint::StaticClass(), UBlueprintGeneratedClass::StaticClass());
        if (!Blueprint)
        {
            return TEXT("Unreal could not make that Blueprint. Nothing was changed.");
        }
        FAssetRegistryModule::AssetCreated(Blueprint);
        Package->MarkPackageDirty();
        bOk = true;
        return FString::Printf(TEXT("Made the Blueprint Content/AETHQORIN/%s from %s. It is not saved: save it in the editor to keep it."), *Name, *Class->GetName());
    }

    return TEXT("That is not a change this plugin makes. Nothing was changed.");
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
    FString Base;
    FString CredentialPath;
    BridgeTarget(Base, CredentialPath);

    if (CredentialPath.IsEmpty())
    {
        return false;
    }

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

#undef LOCTEXT_NAMESPACE
