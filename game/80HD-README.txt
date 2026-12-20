80HD game files
===============

80HD installs these files into %LOCALAPPDATA%\80HD\VODKA and starts the game from there.

What is in here
- VODKA 0.8.1 (vodka.exe, shader-replace, scripts\get-runtimes.ps1), unchanged from the official release.
  GPL-3.0-or-later (LICENSE). Source: https://github.com/skuza-oss/vodka/tree/v0.8.1
- VISE 0.9.0 by letilav0 (xinput1_4.dll, vise_core.dll, ViceHook.dll bridge, plugins\vise-*.asi, scripts\lib,
  scripts\examples, profiles, tools), unchanged from the VISE Runner Bundle. MIT (licenses\VISE-LICENSE.txt).
  Source: https://github.com/letilav0/VISE
- 80HD Mod Menu by EightyHD (plugins\80HD.asi, F5 in game).
- Car HUD by EightyHD (plugins\CarHUD.asi, carhud-telemetry.dll and its images). Car Hud Developed by EightyHD for FurrVI.

Not included
- The game. You need your own copy.
- DLSS, Streamline, FSR, XeSS, D3D12 Agility and SDL3. 80HD downloads them from their official sources
  (Runtimes page), using VODKA's get-runtimes.ps1.
