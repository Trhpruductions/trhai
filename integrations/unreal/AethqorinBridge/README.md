# AETHQORIN Bridge (Unreal Editor plugin)

Lets AETHQORIN answer questions about what your Unreal Editor has open: whether it is running or in play mode, how
many actors are in the level and of which classes, and what is selected (actors, assets, a Blueprint).

It can also make a few changes, which is off until you turn on "Let it make changes" in the Unreal Editor panel on the
Code screen, and each one is held for your yes:

- "add a cube to the level at 0 0 100" (cube, sphere, cylinder, cone, plane, point light, spot light, sun, player start, camera)
- "add a point light called Lamp to the level"
- "move Lamp in the level to 200 0 300"
- "remove Lamp from the level" (only what AETHQORIN added; your own things are left alone)
- "make a character blueprint called Hero" (empty, under Content/AETHQORIN)
- "undo that in the editor" (only when the last change in the editor was AETHQORIN's)

Changes to the level are inside editor transactions, so Ctrl+Z undoes them. A new Blueprint is not part of that:
closing the editor without saving it leaves nothing behind. Nothing is saved until you save.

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
