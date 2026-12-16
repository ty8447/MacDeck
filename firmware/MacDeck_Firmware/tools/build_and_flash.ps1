# Builds the Mac Deck firmware and flashes it to a connected deck.
#   .\tools\build_and_flash.ps1            build and flash
#   .\tools\build_and_flash.ps1 -NoFlash   build only (output in build\MacDeck_Firmware.uf2)
# Uses the arduino-cli bundled with the Arduino IDE. The boot2 override is required: see MacDeck_Firmware.ino.
#   .\tools\build_and_flash.ps1 -Sketch ..\MacDeck_Calibrate   same for another sketch on this board
#   .\tools\build_and_flash.ps1 -Board boards\Example5x5.h    another kind of deck: this file takes the place of Board.h
param([switch]$NoFlash, [string]$Sketch, [string]$Board)
$ErrorActionPreference = 'Stop'

$cli = 'C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe'
if (-not $Sketch) { $Sketch = Split-Path $PSScriptRoot -Parent }
$Sketch = (Resolve-Path $Sketch).Path.TrimEnd('\')
$name = Split-Path $Sketch -Leaf
$result = $name
$from = $Sketch
if ($Board) {
  # builds from a copy, so the files here stay as they are
  $Board = (Resolve-Path $Board).Path
  $result = [IO.Path]::GetFileNameWithoutExtension($Board)
  $from = Join-Path $env:TEMP "macdeck-$result\$name"
  New-Item -ItemType Directory -Force $from | Out-Null
  Copy-Item (Join-Path $Sketch '*') $from -Include *.ino, *.h, *.cpp -Force
  Copy-Item $Board (Join-Path $from 'Board.h') -Force
}
$out = Join-Path $env:TEMP "macdeck-build-$result"
$fqbn = 'rp2040:rp2040:arduino_nano_connect:flash=16777216_8388608'

# Needs the library WiFiNINA (arduino-cli lib install WiFiNINA).
& $cli compile -b $fqbn --build-property 'build.boot2=boot2_generic_03h_4_padded_checksum' --build-path $out $from
if ($LASTEXITCODE) { throw 'compile failed' }
New-Item -ItemType Directory -Force (Join-Path $sketch 'build') | Out-Null
Copy-Item (Join-Path $out "$name.ino.uf2") (Join-Path $sketch "build\$result.uf2")
# Take the name of the user folder out of it, for publishing.
python (Join-Path $PSScriptRoot 'clean_paths.py') (Join-Path $sketch "build\$result.uf2")
# The app carries this firmware, to update decks with.
$bundle = Join-Path $sketch '..\..\app\src-tauri\firmware'
if ($name -eq 'MacDeck_Firmware' -and -not $Board -and (Test-Path $bundle)) {
  Copy-Item (Join-Path $sketch "build\$result.uf2") (Join-Path $bundle 'deck.uf2')
  $v = [regex]::Match((Get-Content -Raw (Join-Path $sketch 'Config.h')), 'FW_VERSION\W+"?([\d.]+)').Groups[1].Value
  if (-not $v) { throw 'no version in Config.h' }
  [IO.File]::WriteAllText((Join-Path $bundle 'version.txt'), $v)
}
if ($NoFlash) { "built: build\$result.uf2"; return }

# Already in bootloader mode (RPI-RP2 drive)? Copy straight on. Otherwise let arduino-cli reset it.
$drive = (Get-Volume | Where-Object FileSystemLabel -eq 'RPI-RP2').DriveLetter
if ($drive) {
  Copy-Item (Join-Path $sketch "build\$result.uf2") "${drive}:\NEW.UF2"
  'flashed via the RPI-RP2 drive'
  return
}
$port = Get-CimInstance Win32_PnPEntity |
  Where-Object { $_.PNPDeviceID -match 'VID_2341&PID_005[EF]' -and $_.Name -match '\((COM\d+)\)' } |
  ForEach-Object { $Matches[1] } | Select-Object -First 1
if (-not $port) { throw 'no deck found: plug it in, or jumper REC to GND while plugging in to get the RPI-RP2 drive' }
& $cli upload -b $fqbn -p $port --input-dir $out $sketch
if ($LASTEXITCODE) { throw 'upload failed' }
