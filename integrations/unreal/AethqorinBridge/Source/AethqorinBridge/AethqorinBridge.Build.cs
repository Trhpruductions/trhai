using UnrealBuildTool;

public class AethqorinBridge : ModuleRules
{
    public AethqorinBridge(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PrivateDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "UnrealEd",
            "EditorSubsystem",
            "AssetRegistry",
            "HTTP",
            "Json"
        });

        if (Target.Platform == UnrealTargetPlatform.Win64)
        {
            // CryptUnprotectData, which opens the credential the app wrote for this Windows user.
            PublicSystemLibraries.Add("Crypt32.lib");
        }
    }
}
