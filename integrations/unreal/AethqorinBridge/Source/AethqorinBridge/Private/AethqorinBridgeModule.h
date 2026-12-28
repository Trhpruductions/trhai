#pragma once

#include "CoreMinimal.h"
#include "Modules/ModuleInterface.h"
#include "Containers/Ticker.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"

class FAethqorinBridgeModule : public IModuleInterface
{
public:
    virtual void StartupModule() override;
    virtual void ShutdownModule() override;

private:
    bool LoadBridgeCredential();
    FString BuildInspectionResult(const FString& Scope, const FString& Query) const;

    bool PollBridge(float DeltaTime);
    void HandlePollResponse(TSharedPtr<IHttpRequest> Request, TSharedPtr<IHttpResponse> Response, bool bSucceeded);
    void CompleteClaim(const FString& Id, const FString& ClaimToken, const FString& Text);

    FString BridgeCredential;
    FTSTicker::FDelegateHandle PollHandle;
    bool bPollInFlight = false;
};
