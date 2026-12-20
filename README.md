# 80HD Launcher

A Windows launcher for GTA VI's VODKA build, by **EightyHD**. It comes with everything set up:

- **VODKA 0.8.1**: `vodka.exe` from the official release, unchanged
- **VISE 0.9.0**: mod loader, Luau scripts and mouse and keyboard support
- **80HD Mod Menu**: press **F5** in game
- **Car HUD**: speed, gear and RPM while you drive

You need your own copy of the game. Graphics runtimes (DLSS, Streamline, FSR, XeSS, D3D12 Agility, SDL3) are downloaded from their publishers by the launcher, on the **Runtimes** page.

## Install

1. Download `80HD-Setup-<version>.exe` from [Releases](https://github.com/jaydrifts9k-bot/80hd-app/releases/latest).
2. Run it. No admin rights needed; it installs to `%LOCALAPPDATA%\Programs\80HD`.
3. Open 80HD, set your game folder under **Settings → Launcher → Folders**, and press **Play**.

80HD checks for its own updates and for new VODKA releases when it starts, and asks before installing anything.

If you already use VODKA, 80HD brings your runtimes, settings and mods over on first start. Your VODKA folder isn't changed.

## Features

- Every VODKA 0.8.1 setting (graphics, display, controls, game, advanced), presets, profiles and the VRAM estimate
- Play-as cards with a menu: Options, Locate, Open in Explorer, Update VODKA, Pre-compile shaders + pipelines, Archive
- Runtimes page using VODKA's own `get-runtimes.ps1` (downloads are checked by SHA-256 and signature)
- Mods page for VISE plugins, Luau scripts and native mods
- 80HD Menu settings, custom content, tools and logs
- Rotating background photos (drop your own into the Backgrounds folder)
- Optional 80HD F9 performance panel: VODKA built from source with `core/80hd-panel.patch` (Settings → Launcher)

## Build from source

Needs Node.js 20+ and NSIS (`makensis`).

```
npm install
npm run build
```

Put the game files in `game/` first (VODKA release files, the VISE Runner Bundle files, `80HD.asi` and the Car HUD files); see `game/80HD-README.txt`. The installer and `SHA256SUMS.txt` end up in `dist/`. Upload both to a release: the in-app updater needs both.

## Credits and licenses

- **80HD Launcher** by EightyHD: GPL-3.0-or-later (`LICENSE`). It contains code ported from VODKA's launcher (settings list, descriptions, presets, VRAM estimate).
- **VODKA** by skuza and contributors: GPL-3.0-or-later. Source for the included version: https://github.com/skuza-oss/vodka/tree/v0.8.1
- **VISE** by letilav0: MIT (`licenses/VISE-LICENSE.txt` in the game files). https://github.com/letilav0/VISE
- **80HD Mod Menu** and **Car HUD** by EightyHD. Car Hud Developed by EightyHD for FurrVI.
- Fonts: Montserrat and Inter (SIL Open Font License).

80HD is a fan project. It isn't affiliated with Rockstar Games or Take-Two Interactive, and doesn't include any game files.
