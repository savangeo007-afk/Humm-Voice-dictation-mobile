param(
  [string]$WebsiteUrl = 'https://humm.co.in'
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$androidRoot = Join-Path $projectRoot 'android'
$credentialRoot = Join-Path $env:LOCALAPPDATA 'HummRelease\com.hum.voice'
$keystorePath = Join-Path $credentialRoot 'humm-upload.p12'
$passwordPath = Join-Path $credentialRoot 'upload-password.dpapi'
$toolchainRoot = 'D:\HummUpgradeToolchain'
$javaHome = 'C:\Program Files\Microsoft\jdk-17.0.21.21-hotspot'

if (!(Test-Path -LiteralPath $keystorePath)) {
  throw "Play upload keystore is missing at $keystorePath"
}
if (!(Test-Path -LiteralPath $passwordPath)) {
  throw "DPAPI protected keystore password is missing at $passwordPath"
}
if (!(Test-Path -LiteralPath (Join-Path $toolchainRoot 'humm-short-cmake.init.gradle'))) {
  throw 'The Android build toolchain is missing its CMake path init script.'
}

$encryptedPassword = (Get-Content -LiteralPath $passwordPath -Raw).Trim()
$securePassword = ConvertTo-SecureString -String $encryptedPassword
$plainPassword = [Net.NetworkCredential]::new('', $securePassword).Password

$env:JAVA_HOME = $javaHome
$env:ANDROID_HOME = Join-Path $toolchainRoot 'sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:GRADLE_USER_HOME = Join-Path $toolchainRoot 'gradle'
$env:TEMP = Join-Path $toolchainRoot 'temp'
$env:TMP = $env:TEMP
$env:Path = (Join-Path $toolchainRoot 'node-24.23.0') + ';' + $env:Path
$env:HUMM_ANDROID_PRODUCTION_WEBSITE_URL = $WebsiteUrl
$env:ORG_GRADLE_PROJECT_HUMM_UPLOAD_STORE_FILE = $keystorePath
$env:ORG_GRADLE_PROJECT_HUMM_UPLOAD_STORE_PASSWORD = $plainPassword
$env:ORG_GRADLE_PROJECT_HUMM_UPLOAD_KEY_ALIAS = 'humm-play-upload'
$env:ORG_GRADLE_PROJECT_HUMM_UPLOAD_KEY_PASSWORD = $plainPassword

try {
  Push-Location $androidRoot
  try {
    & .\gradlew.bat :app:bundleProductionRelease `
      --init-script (Join-Path $toolchainRoot 'humm-short-cmake.init.gradle') `
      --console=plain `
      --max-workers=2
    if ($LASTEXITCODE -ne 0) {
      throw "Android bundle build failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
} finally {
  Remove-Item Env:ORG_GRADLE_PROJECT_HUMM_UPLOAD_STORE_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:ORG_GRADLE_PROJECT_HUMM_UPLOAD_KEY_PASSWORD -ErrorAction SilentlyContinue
  $plainPassword = $null
  $securePassword = $null
}
