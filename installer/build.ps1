# Builds installer\dist\SlideKit安装.exe with the .NET Framework compiler that ships with Windows.
$ErrorActionPreference = 'Stop'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$dist = Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$out = Join-Path $dist 'SlideKit安装.exe'
& $csc /nologo /target:winexe /optimize+ /codepage:65001 "/out:$out" /r:System.Windows.Forms.dll (Join-Path $PSScriptRoot 'SlideKitOpen.cs')
if ($LASTEXITCODE) { throw "csc failed ($LASTEXITCODE)" }
Get-Item $out | Select-Object FullName, Length
