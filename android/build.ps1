# Builds android/dist/SlideKit.apk with the Android SDK command-line tools only (no Gradle, no network).
# Runs on Windows and Linux (PowerShell 7).
#   ANDROID_HOME   Android SDK with build-tools and platforms/android-34
#   JAVA_HOME      JDK 17+ (javac, keytool)
#
# Debug (default):  ./android/build.ps1
#   Signed with a throwaway debug key in android/keystore/ (created on first build, never committed).
#   Fine for testing on your own phone; such APKs cannot upgrade a release install.
#
# Release:          ./android/build.ps1 -Release
#   Needs the release key from the environment, never from a file in the repo:
#     SLIDEKIT_KEYSTORE           path to the .jks file, or
#     SLIDEKIT_KEYSTORE_BASE64    the .jks file as base64 (CI secrets)
#     SLIDEKIT_STORE_PASSWORD     keystore password
#     SLIDEKIT_KEY_ALIAS          key alias
#     SLIDEKIT_KEY_PASSWORD       key password
#     SLIDEKIT_CERT_SHA256        expected certificate SHA-256 (optional until the first release;
#                                 afterwards it stops a build signed with the wrong key)
#   Missing values stop the build: a release is never signed with a new or different key.
param([switch]$Release)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$root = Split-Path $here
$win = $IsWindows -or $env:OS -eq 'Windows_NT'
$exe = if ($win) { '.exe' } else { '' }
$bat = if ($win) { '.bat' } else { '' }

$sdk = $env:ANDROID_HOME ?? $env:ANDROID_SDK_ROOT
if (-not $sdk) { throw 'Set ANDROID_HOME to the Android SDK folder.' }
$tools = Get-ChildItem (Join-Path $sdk 'build-tools') | Sort-Object { [version]($_.Name -replace '[^\d.]', '') } | Select-Object -Last 1
$platform = Join-Path $sdk 'platforms' 'android-34' 'android.jar'
if (-not (Test-Path $platform)) { throw "Missing $platform (install platforms;android-34)." }
$jdk = $env:JAVA_HOME
if (-not $jdk -or -not (Test-Path (Join-Path $jdk 'bin' "javac$exe"))) {
  $jdk = (Get-ChildItem 'D:\', 'C:\Program Files\Java', 'C:\Program Files\Eclipse Adoptium' -Directory -ErrorAction SilentlyContinue | Where-Object Name -match 'jdk-?(1[7-9]|2\d)' | Select-Object -First 1).FullName
}
if (-not $jdk) { throw 'Set JAVA_HOME to a JDK 17+ folder.' }
$javac = Join-Path $jdk 'bin' "javac$exe"; $keytool = Join-Path $jdk 'bin' "keytool$exe"
$env:JAVA_HOME = $jdk
$aapt2 = Join-Path $tools.FullName "aapt2$exe"; $d8 = Join-Path $tools.FullName "d8$bat"
$zipalign = Join-Path $tools.FullName "zipalign$exe"; $apksigner = Join-Path $tools.FullName "apksigner$bat"

# Check the signing inputs before spending time on the build.
$temp = $null
if ($Release) {
  $missing = @('SLIDEKIT_STORE_PASSWORD', 'SLIDEKIT_KEY_ALIAS', 'SLIDEKIT_KEY_PASSWORD') | Where-Object { -not [Environment]::GetEnvironmentVariable($_) }
  if (-not $env:SLIDEKIT_KEYSTORE -and -not $env:SLIDEKIT_KEYSTORE_BASE64) { $missing += 'SLIDEKIT_KEYSTORE or SLIDEKIT_KEYSTORE_BASE64' }
  if ($missing) { throw "Release signing needs: $($missing -join ', '). See installer/README.md." }
  if ($env:SLIDEKIT_KEYSTORE_BASE64) {
    $temp = Join-Path ([IO.Path]::GetTempPath()) ("sk-" + [guid]::NewGuid())
    New-Item -ItemType Directory $temp | Out-Null
    $keystore = Join-Path $temp 'release.jks'
    [IO.File]::WriteAllBytes($keystore, [Convert]::FromBase64String(($env:SLIDEKIT_KEYSTORE_BASE64 -replace '\s', '')))
  } else {
    $keystore = $env:SLIDEKIT_KEYSTORE
    if (-not (Test-Path $keystore)) { throw "Release keystore not found: $keystore" }
  }
}

try {
  $build = Join-Path $here 'build'; $dist = Join-Path $here 'dist'
  Remove-Item -Recurse -Force $build -ErrorAction SilentlyContinue
  foreach ($d in $build, $dist, "$build/classes", "$build/dex", "$build/assets/editor", "$build/assets/js/vendor", "$build/assets/css") { New-Item -ItemType Directory -Force $d | Out-Null }

  # The editor ships inside the app for "new presentation" (exported projects carry their own copy).
  Push-Location $root
  node cli/pack-editor.js
  if ($LASTEXITCODE) { throw 'pack-editor failed' }
  Pop-Location
  Copy-Item "$root/editor/*.js", "$root/editor/*.css", "$root/editor/editor.html" "$build/assets/editor/"
  Copy-Item "$root/js/*.js" "$build/assets/js/"
  Copy-Item "$root/js/vendor/*.js" "$build/assets/js/vendor/"
  Copy-Item "$root/css/*.css" "$build/assets/css/"

  & $aapt2 compile --dir "$here/res" -o "$build/res.zip"; if ($LASTEXITCODE) { throw 'aapt2 compile failed' }
  $version = if ($env:SLIDEKIT_VERSION) { $env:SLIDEKIT_VERSION } else { '1.0' }
  $code = if ($env:SLIDEKIT_VERSION_CODE) { $env:SLIDEKIT_VERSION_CODE } else { '1' }
  & $aapt2 link -o "$build/base.apk" -I $platform --manifest "$here/AndroidManifest.xml" "$build/res.zip" --min-sdk-version 24 --target-sdk-version 34 --auto-add-overlay --version-name $version --version-code $code
  if ($LASTEXITCODE) { throw 'aapt2 link failed' }
  $sources = Get-ChildItem -Recurse "$here/src" -Filter *.java | ForEach-Object FullName
  & $javac -nowarn --release 11 -encoding UTF-8 -classpath $platform -d "$build/classes" $sources 2>&1 | Where-Object { $_ -notmatch '^Note:|^注' }
  if ($LASTEXITCODE) { throw 'javac failed' }
  $classes = Get-ChildItem -Recurse "$build/classes" -Filter *.class | ForEach-Object FullName
  & $d8 --release --min-api 24 --lib $platform --output "$build/dex" $classes; if ($LASTEXITCODE) { throw 'd8 failed' }
  # Add classes.dex and the assets with forward-slash entry names (Android cannot find "assets/editor\x.js").
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::Open("$build/base.apk", 'Update')
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$build/dex/classes.dex", 'classes.dex') | Out-Null
  $assets = (Resolve-Path "$build/assets").Path
  foreach ($f in Get-ChildItem -Recurse -File $assets) {
    $entry = 'assets/' + $f.FullName.Substring($assets.Length + 1).Replace('\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $entry) | Out-Null
  }
  $zip.Dispose()
  & $zipalign -f -p 4 "$build/base.apk" "$build/aligned.apk"; if ($LASTEXITCODE) { throw 'zipalign failed' }

  $apk = Join-Path $dist ($Release ? "SlideKit-$version.apk" : 'SlideKit-debug.apk')
  if ($Release) {
    # Passwords go to apksigner through the environment, never on the command line.
    & $apksigner sign --ks $keystore --ks-key-alias $env:SLIDEKIT_KEY_ALIAS --ks-pass env:SLIDEKIT_STORE_PASSWORD --key-pass env:SLIDEKIT_KEY_PASSWORD --out $apk "$build/aligned.apk"
    if ($LASTEXITCODE) { throw 'apksigner failed' }
  } else {
    $debugKey = Join-Path $here 'keystore' 'debug.jks'
    if (-not (Test-Path $debugKey)) {
      New-Item -ItemType Directory -Force (Split-Path $debugKey) | Out-Null
      & $keytool -genkeypair -keystore $debugKey -alias debug -keyalg RSA -keysize 2048 -validity 10000 -storepass android -keypass android -dname 'CN=SlideKit Debug' 2>&1 | Out-Null
      if ($LASTEXITCODE) { throw 'keytool failed' }
    }
    & $apksigner sign --ks $debugKey --ks-key-alias debug --ks-pass pass:android --key-pass pass:android --out $apk "$build/aligned.apk"
    if ($LASTEXITCODE) { throw 'apksigner failed' }
  }

  $certs = & $apksigner verify --print-certs $apk
  if ($LASTEXITCODE) { throw 'APK did not verify' }
  $sha = ($certs | Select-String 'certificate SHA-256 digest:\s*([0-9a-f]+)' | Select-Object -First 1).Matches[0].Groups[1].Value
  if ($Release -and $env:SLIDEKIT_CERT_SHA256 -and $sha -ne $env:SLIDEKIT_CERT_SHA256.ToLower()) {
    Remove-Item $apk
    throw "APK is signed with certificate $sha, not the published release certificate $($env:SLIDEKIT_CERT_SHA256). Wrong key?"
  }
  if ($Release -and -not $env:SLIDEKIT_CERT_SHA256) { Write-Warning "No SLIDEKIT_CERT_SHA256 set. Save this fingerprint as that secret after the first release: $sha" }
  Get-Item $apk | Select-Object FullName, @{ n = 'MB'; e = { [math]::Round($_.Length / 1MB, 2) } }, @{ n = 'CertSHA256'; e = { $sha } }
} finally {
  if ($temp) { Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue }
}
