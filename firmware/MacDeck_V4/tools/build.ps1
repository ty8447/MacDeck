# Builds the V4 firmware, and with -Port flashes it over USB (hold BOOT, press RESET, let go of BOOT first).
#   .\tools\build.ps1                 build only: build\MacDeck_V4.bin is what the app sends to a deck that runs
#   .\tools\build.ps1 -Port COM7      build and flash a new controller
# Uses the arduino-cli bundled with the Arduino IDE and the esp32 core 3.3 (Boards Manager: "esp32" by Espressif).
param([string]$Port)
$ErrorActionPreference = 'Stop'
$cli = 'C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe'
$sketch = Split-Path $PSScriptRoot
$out = Join-Path $sketch 'build'
# ESP32-S3-WROOM-2-N32R16V: octal flash and PSRAM, 32 MB. USB-OTG, so the deck is a keyboard and a serial port at once.
$fqbn = 'esp32:esp32:esp32s3:PSRAM=opi,FlashMode=opi,FlashSize=32M,USBMode=default,CDCOnBoot=default,PartitionScheme=custom,CPUFreq=240,DebugLevel=none'
& $cli compile -b $fqbn --build-path "$out\tmp" --output-dir $out $sketch
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Write-Host "built: build\MacDeck_V4.ino.bin"
# the app carries it, to update decks that run
$bundle = Join-Path $sketch '..\..\app\src-tauri\firmware'
if (Test-Path $bundle) {
  Copy-Item (Join-Path $out 'MacDeck_V4.ino.bin') (Join-Path $bundle 'deck-v4.bin')
  $v = (Select-String -Path (Join-Path $sketch 'Config.h') -Pattern '#define FW_VERSION "([^"]+)"').Matches[0].Groups[1].Value
  [IO.File]::WriteAllText((Join-Path $bundle 'version-v4.txt'), $v)
}
if ($Port) {
  & $cli upload -b $fqbn -p $Port --input-dir $out $sketch
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
