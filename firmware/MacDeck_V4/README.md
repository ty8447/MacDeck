# Mac Deck V4 firmware (untested draft)

For the ESP32-S3-WROOM-2 on the V4 main board. **Nobody has run it on a V4 yet**, because no V4 has been built. It builds, and the parts that can run on a computer are tested (see below), but the screen timings, the key chips, the storage and the radio have only been written against their data sheets.

One firmware serves every size the [board maker](../../hardware/v4/README.md) makes. The board maker writes a `layout.json` for each board, with the screen, every key and dial and the chip pin it is wired to. The app sends that file to the deck once.

## What it does

- **USB**: the app, shortcuts, media keys and MIDI, as on V3.
- **Wi-Fi**: the same encrypted link as V3, set up from the app over USB.
- **Bluetooth**: the deck is a wireless keyboard, so its keys work on a paired computer, tablet or phone without the app. The app can also reach it over Bluetooth, for everything but storing pictures, which is too slow there. The app gets in only with a key it gave the deck over USB, so pairing alone does not let anyone else change it.
- **Time**: from the clock chip on the main board, from the app when it connects, and from the internet on Wi-Fi. Keys that show the time or the date are drawn by the deck itself when the app is not there, so they keep working on the deck alone.
- **Home Assistant**: on Wi-Fi, without a computer. See below.
- **Optional blocks**: it looks for each at power-on and works without any of them. With a micro SD card, its pictures are copied into PSRAM a little at a time while the deck is idle (the page on the screen first, up to 12 MB), so even a slow card never slows down drawing. Without a card (or the soldered storage chip of the first boards) the pictures go into the controller's own flash (about 24 MB). With the light and hand sensor, brightness follows the room, a hand wakes the screen, and the screen dims when nobody is there. The key buzz clicks on every press, the status light shows the connection and charging, and temperature, humidity, light and a hand near go to Home Assistant.
- **Battery**: the gauge, and whether the cable powers it and charges it, are in what the deck tells the app. The POWER button needs no firmware.
- Everything V3 does on its own: pages and profiles, timers and stopwatches, dial functions, animations, second looks, safe updates that go back by themselves, safe mode after a freeze.

## Put it on a new controller

1. Install the Arduino IDE 2 and, in its Boards Manager, **esp32** by Espressif (3.3 or later). In the Library Manager, **Adafruit GFX Library**.
2. Plug the main board in. Hold **BOOT**, press **RESET**, let go of **BOOT**.
3. In PowerShell, in this folder: `.\tools\build.ps1 -Port COM7` (the port the board shows up as).
4. Open the Mac Deck app. It shows **V4 connected: it needs its board file**. Press **Send the board file** and pick the `layout.json` from the folder that the board maker made. The deck starts again with it.

After that the app updates the firmware by itself, like on V3.

Building by hand: board "ESP32S3 Dev Module", PSRAM "OPI PSRAM", Flash Mode "OPI 80MHz", Flash Size "32MB", USB Mode "USB-OTG (TinyUSB)", Partition Scheme "Custom" (uses `partitions.csv`).

## Home Assistant

The deck talks MQTT to the broker that Home Assistant uses, such as its **Mosquitto broker** add-on, with the **MQTT** integration set up.

1. In Home Assistant, make a user of its own for the deck (Settings, People, Users).
2. Put the deck on Wi-Fi in the app (Deck settings).
3. In the same place, under **Home Assistant**, enter the address of Home Assistant, the MQTT port (1883), and that user and its password. This goes over the cable.

The deck then shows up in Home Assistant under Settings, Devices, as **Mac Deck** and the last digits of its serial number. Every key is an event entity with the events `press` and `release`, every dial one with `left`, `right`, `press` and `release`, and there is a battery sensor. Use them as triggers in automations. This works while the app is connected too, and Bluetooth can be the keyboard of a computer at the same time.

## Tested so far

- It builds: 1.5 MB of the 4 MB program area.
- `tools/board_test.cpp` reads all 462 `layout.json` files the board maker can make, as the deck does.
- `tools/crypto_test.cpp`: the Wi-Fi encryption against the test vector of RFC 8439.
- Nothing of the clock chip, Home Assistant or the optional blocks has run yet.

Still to prove on a real board: the screen timings (in `Board.cpp`, a `layout.json` can bring its own), the key chips and dials, the storage, USB, Wi-Fi and Bluetooth range, and the battery gauge.
