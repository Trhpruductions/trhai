# AETHQORIN Bridge (Unreal Editor plugin)

Lets AETHQORIN answer questions about what your Unreal Editor has open: whether it is running or in play mode, how
many actors are in the level and of which classes, and what is selected (actors, assets, a Blueprint). It reads only.

## Install

1. Copy the `AethqorinBridge` folder into your project's `Plugins` folder.
2. In AETHQORIN, ask "Is Unreal connected?" once. The first time, this writes the credential the plugin reads.
3. Open the project in Unreal Editor and accept the offer to build the plugin. It needs a C++ toolchain (Visual Studio).
4. If the build fails while Live Coding is on, close the editor and build again.

## How it works

The editor asks the app on `127.0.0.1:4000` for work once a second, with a key that only your Windows account can
open (`%LOCALAPPDATA%\\TRHAI\\unreal-bridge.dpapi`, protected by Windows DPAPI). Nothing leaves the PC.

## State

Proven on 2026-12-28 with Unreal Engine 5.8: the plugin built with `BuildPlugin`, loaded in an editor, and AETHQORIN listed the open level's actors. Only that level inspection was tried; selection and larger levels were not.
