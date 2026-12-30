$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$cache=Join-Path $PSScriptRoot 'build/iphone-dependencies'
New-Item -ItemType Directory -Path $cache -Force | Out-Null
function Get-Verified($url,$file,$expected){
 if(-not(Test-Path -LiteralPath $file)){Invoke-WebRequest -Uri $url -OutFile $file}
 if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected){throw ('Dependency hash mismatch: '+$file)}
}
$mirror=Join-Path $cache 'iPhoneMirror.zip'
Get-Verified 'https://github.com/RayrenSX/iPhoneMirror/releases/download/v1.8.5-pre7/iPhoneMirror-v1.8.5-pre7-win-x64.zip' $mirror 'DBB86A210309FD81D584EFC2FA5207876DC3B281D55DE387E0EB9E19FEA0360D'
Expand-Archive -LiteralPath $mirror -DestinationPath runtime/iphone-mirror -Force
$package=Join-Path $cache 'mediadevices.zip'
Get-Verified 'https://api.nuget.org/v3-flatcontainer/mediadevices/1.10.0/mediadevices.1.10.0.nupkg' $package '9B190A82C9F2BC70F0F494D5148F4DC71F1516E9407DA4AC077D46D8F15A029A'
Expand-Archive -LiteralPath $package -DestinationPath (Join-Path $cache 'mediadevices') -Force
New-Item -ItemType Directory -Path runtime/iphone-files,runtime/third-party-sources -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $cache 'mediadevices/lib/net48/MediaDevices.dll') -Destination runtime/iphone-files/MediaDevices.dll -Force
Invoke-WebRequest 'https://raw.githubusercontent.com/Bassman2/MediaDevices/main/LICENSE' -OutFile runtime/iphone-files/LICENSE.MediaDevices.txt
$compiler=Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
& $compiler /nologo /platform:x64 /target:exe /out:runtime\iphone-files\IPhoneFiles.exe /reference:runtime\iphone-files\MediaDevices.dll /reference:System.Web.Extensions.dll .\lib\IPhoneFiles.cs
if($LASTEXITCODE -ne 0){throw 'WPD helper build failed'}
Invoke-WebRequest 'https://codeload.github.com/RayrenSX/iPhoneMirror/zip/refs/tags/v1.8.5-pre7' -OutFile runtime/third-party-sources/iPhoneMirror-source-v1.8.5-pre7.zip
Write-Output 'IPHONE_DEPENDENCIES_READY (no driver was installed)'
