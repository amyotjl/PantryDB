# Builds the release APK. Downloads can fail on a flaky connection, so the
# Gradle build is retried a few times; finished work is kept between tries.
param(
  [string]$Architectures = 'arm64-v8a',
  [int]$Tries = 8
)

$root = Split-Path -Parent $PSScriptRoot
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NODE_ENV = 'production'
# Some networks break Java's TLS 1.3 downloads ("bad_record_mac"); TLS 1.2 avoids it.
$env:JAVA_TOOL_OPTIONS = '-Dhttps.protocols=TLSv1.2 -Djdk.tls.client.protocols=TLSv1.2'
$log = Join-Path $root 'build-release.log'

if (-not (Test-Path (Join-Path $root 'android\gradlew.bat'))) {
  cmd /c "cd /d `"$root`" && npx expo prebuild --platform android --no-install"
}

for ($i = 1; $i -le $Tries; $i++) {
  Write-Output "Build attempt $i of $Tries"
  cmd /c "cd /d `"$root\android`" && .\gradlew.bat assembleRelease -PreactNativeArchitectures=$Architectures --console=plain > `"$log`" 2>&1"
  if ($LASTEXITCODE -eq 0) {
    Write-Output "Built: $root\android\app\build\outputs\apk\release\app-release.apk"
    exit 0
  }
  $network = Select-String -Path $log -Pattern 'Could not (GET|download|resolve|HEAD)|bad_record_mac|timed out|Connection reset' -Quiet
  if (-not $network) {
    Write-Output 'Build failed for a reason other than the network. See build-release.log.'
    exit 1
  }
}
Write-Output 'Build kept failing on downloads. Check the connection and run again.'
exit 1
