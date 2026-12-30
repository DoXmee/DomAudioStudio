#Requires -Version 7.0
[CmdletBinding()]
param(
    [string]$FFmpegBin,
    [switch]$SkipIPhone,
    [switch]$AssetsOnly
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
if (-not $IsWindows) { throw 'Windows x64 required' }
Push-Location (Join-Path $PSScriptRoot 'dom_audio_desktop')
try {
    if (-not $FFmpegBin) { $FFmpegBin = Split-Path (Get-Command ffmpeg.exe -CommandType Application).Source }
    $FFmpegBin=(Resolve-Path -LiteralPath $FFmpegBin).Path
    $media='runtime/assets/demo-media'
    foreach ($dir in @('build','evidence','runtime/bin',"$media/design_preview")) {
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
    }
    foreach ($name in @('ffmpeg','ffprobe','ffplay')) {
        Copy-Item -LiteralPath (Join-Path $FFmpegBin "$name.exe") -Destination 'runtime/bin' -Force
    }
    Get-ChildItem -LiteralPath $FFmpegBin -File | Where-Object {
        $_.Name -match '^(av(codec|device|filter|format|util)|postproc|sw(resample|scale))-\d+\.dll$'
    } | Copy-Item -Destination 'runtime/bin' -Force
    foreach ($name in @('ffmpeg','ffprobe','ffplay')) {
        & ".\runtime\bin\$name.exe" -version | Out-Null
        if ($LASTEXITCODE -ne 0) {throw "Check FFmpeg dependency $name"}
    }
    Copy-Item -LiteralPath ../dom_audio_lab/vendor -Destination runtime/assets -Recurse -Force
    Copy-Item -LiteralPath ../dom_audio_demo/social_buttons.py -Destination $media -Force
    python ../dom_audio_demo/design_preview/music_v5.py
    if ($LASTEXITCODE -ne 0) {throw 'Could not generate intro audio'}
    Copy-Item -LiteralPath ../dom_audio_demo/design_preview/original_music_v5.wav -Destination "$media/design_preview" -Force
    # Generate a neutral, locally reproducible background instead of shipping a personal recording.
    & .\runtime\bin\ffmpeg.exe -nostdin -v error -y -f lavfi -i 'testsrc2=size=1280x720:rate=30:duration=8' -an -c:v libx264 -threads 2 -preset veryfast -pix_fmt yuv420p "$media/gameplay.mp4"
    if ($LASTEXITCODE -ne 0) {throw 'FFmpeg with libx264 required'}
    # Browser download tests require a valid MP3, never an actual user's voice.
    & .\runtime\bin\ffmpeg.exe -nostdin -v error -y -f lavfi -i 'anullsrc=r=24000:cl=mono' -t 3 -c:a libmp3lame -b:a 96k "$media/test-audio.mp3"
    if ($LASTEXITCODE -ne 0) {throw 'FFmpeg with libmp3lame required'}
    if ($AssetsOnly) {return}
    npm.cmd ci --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) {throw 'npm ci failed'}
    node node_modules/electron/install.js
    if ($LASTEXITCODE -ne 0) {throw 'Electron installation failed'}
    if (!$SkipIPhone) { & ./build-iphone.ps1 }
    & ./build-renderer.ps1
    if (!(Test-Path runtime/renderer/DomRenderer.exe)) {throw 'Missing renderer'}
    Write-Output 'Ready. Run npm start in dom_audio_desktop.'
} finally {
    Pop-Location
}
