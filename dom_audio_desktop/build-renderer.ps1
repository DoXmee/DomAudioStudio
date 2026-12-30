$ErrorActionPreference='Stop'
$desktopRoot=$PSScriptRoot
$labRoot=Join-Path (Split-Path $desktopRoot -Parent) 'dom_audio_lab'
$demoRoot=Join-Path (Split-Path $desktopRoot -Parent) 'dom_audio_demo'
python -m PyInstaller --noconfirm --onedir --console --name DomRenderer --distpath "$desktopRoot/runtime/renderer-build" --workpath "$desktopRoot/build/pyinstaller" --specpath "$desktopRoot/build" --paths "$labRoot" --paths "$demoRoot" --hidden-import scene_layout --hidden-import picture_pack --hidden-import picture_frame --hidden-import layout_audit --hidden-import locked_frame --hidden-import integrated_brand --hidden-import branding --hidden-import long_renderer --hidden-import gameplay_timeline --hidden-import motion --hidden-import watermark --hidden-import social_buttons --hidden-import iphone_capture --hidden-import video_quality --add-data "$labRoot/vendor;vendor" "$labRoot/engine.py"
if($LASTEXITCODE -ne 0){throw 'PyInstaller build failed'}
New-Item -ItemType Directory -Path "$desktopRoot/runtime/renderer" -Force | Out-Null
Copy-Item -Path "$desktopRoot/runtime/renderer-build/DomRenderer/*" -Destination "$desktopRoot/runtime/renderer" -Recurse -Force
# Native Core resolves its USB configuration helper beside the HOST executable.
$mirrorRoot=Join-Path $desktopRoot 'runtime/iphone-mirror/iPhoneMirror-v1.8.5-pre7-win-x64'
foreach($name in @('iPhoneMirror.UsbConfigurationSwitch.exe','libusb0.dll','libusb-1.0.dll','msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll')){
 if(Test-Path -LiteralPath (Join-Path $mirrorRoot $name)){Copy-Item -LiteralPath (Join-Path $mirrorRoot $name) -Destination (Join-Path $desktopRoot ('runtime/renderer/'+$name)) -Force}
}
