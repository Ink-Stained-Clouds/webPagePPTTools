# Builds android\dist\SlideKit.apk with the Android SDK command-line tools only (no Gradle, no network).
#   ANDROID_HOME   Android SDK with build-tools and platforms\android-34
#   JAVA_HOME      JDK 17+ (javac, keytool)
# The APK is signed with a local key kept in android\keystore (created on first build; not committed).
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$root = Split-Path $here
$sdk = $env:ANDROID_HOME ?? $env:ANDROID_SDK_ROOT
if (-not $sdk) { throw 'Set ANDROID_HOME to the Android SDK folder.' }
$tools = Get-ChildItem (Join-Path $sdk 'build-tools') | Sort-Object { [version]($_.Name -replace '[^\d.]', '') } | Select-Object -Last 1
$platform = Join-Path $sdk 'platforms\android-34\android.jar'
if (-not (Test-Path $platform)) { throw "Missing $platform (install platforms;android-34)." }
$jdk = $env:JAVA_HOME
if (-not $jdk -or -not (Test-Path (Join-Path $jdk 'bin\javac.exe'))) { $jdk = (Get-ChildItem 'D:\', 'C:\Program Files\Java', 'C:\Program Files\Eclipse Adoptium' -Directory -ErrorAction SilentlyContinue | Where-Object Name -match 'jdk-?(1[7-9]|2\d)' | Select-Object -First 1).FullName }
if (-not $jdk) { throw 'Set JAVA_HOME to a JDK 17+ folder.' }
$javac = Join-Path $jdk 'bin\javac.exe'; $keytool = Join-Path $jdk 'bin\keytool.exe'
$env:JAVA_HOME = $jdk
$aapt2 = Join-Path $tools.FullName 'aapt2.exe'; $d8 = Join-Path $tools.FullName 'd8.bat'
$zipalign = Join-Path $tools.FullName 'zipalign.exe'; $apksigner = Join-Path $tools.FullName 'apksigner.bat'

$build = Join-Path $here 'build'; $dist = Join-Path $here 'dist'
Remove-Item -Recurse -Force $build -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $build, $dist, "$build\classes", "$build\dex", "$build\assets\editor", "$build\assets\js\vendor", "$build\assets\css" | Out-Null

# The editor ships inside the app for "new presentation" (exported projects carry their own copy).
Push-Location $root
node cli/pack-editor.js
if ($LASTEXITCODE) { throw 'pack-editor failed' }
Pop-Location
Copy-Item "$root\editor\*.js", "$root\editor\*.css", "$root\editor\editor.html" "$build\assets\editor\"
Copy-Item "$root\js\*.js" "$build\assets\js\"
Copy-Item "$root\js\vendor\*.js" "$build\assets\js\vendor\"
Copy-Item "$root\css\*.css" "$build\assets\css\"

& $aapt2 compile --dir "$here\res" -o "$build\res.zip"; if ($LASTEXITCODE) { throw 'aapt2 compile failed' }
& $aapt2 link -o "$build\base.apk" -I $platform --manifest "$here\AndroidManifest.xml" "$build\res.zip" --min-sdk-version 24 --target-sdk-version 34 --auto-add-overlay
if ($LASTEXITCODE) { throw 'aapt2 link failed' }
$sources = Get-ChildItem -Recurse "$here\src" -Filter *.java | ForEach-Object FullName
& $javac -nowarn --release 11 -encoding UTF-8 -classpath $platform -d "$build\classes" $sources 2>&1 | Where-Object { $_ -notmatch '^Note:|^注' }; if ($LASTEXITCODE) { throw 'javac failed' }
$classes = Get-ChildItem -Recurse "$build\classes" -Filter *.class | ForEach-Object FullName
& $d8 --release --min-api 24 --lib $platform --output "$build\dex" $classes; if ($LASTEXITCODE) { throw 'd8 failed' }
# Add classes.dex at the root of the APK.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open("$build\base.apk", 'Update')
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$build\dex\classes.dex", 'classes.dex') | Out-Null
# Assets with forward-slash entry names (Android cannot find "assets/editor\x.js").
foreach ($f in Get-ChildItem -Recurse -File "$build\assets") {
  $entry = 'assets/' + $f.FullName.Substring("$build\assets\".Length).Replace('\', '/')
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $entry) | Out-Null
}
$zip.Dispose()
& $zipalign -f -p 4 "$build\base.apk" "$build\aligned.apk"; if ($LASTEXITCODE) { throw 'zipalign failed' }

$keystore = Join-Path $here 'keystore\slidekit.jks'
if (-not (Test-Path $keystore)) {
  New-Item -ItemType Directory -Force (Split-Path $keystore) | Out-Null
  & $keytool -genkeypair -keystore $keystore -alias slidekit -keyalg RSA -keysize 2048 -validity 10000 -storepass slidekit -keypass slidekit -dname 'CN=SlideKit' 2>&1 | Out-Null
  if ($LASTEXITCODE) { throw 'keytool failed' }
}
$apk = Join-Path $dist 'SlideKit.apk'
& $apksigner sign --ks $keystore --ks-pass pass:slidekit --key-pass pass:slidekit --out $apk "$build\aligned.apk"; if ($LASTEXITCODE) { throw 'apksigner failed' }
& $apksigner verify $apk; if ($LASTEXITCODE) { throw 'APK did not verify' }
Get-Item $apk | Select-Object FullName, @{ n = 'MB'; e = { [math]::Round($_.Length / 1MB, 2) } }
