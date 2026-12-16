# Make your own size

The deck does not have to be 5 x 3. You describe yours in one file, and the deck tells the app its rows, columns and dials when
it connects. The app then draws your deck, and the setup guide checks every key and dial you have.

**Tested sizes:** 5 x 3 on a real deck, and 10 x 6, 8 x 8 with four dials, 5 x 5, 8 x 3 with three dials
and 3 x 2 without dials on simulated ones.

## What is possible

| | |
|---|---|
| Keys | up to 8 columns and 8 rows, or 10 columns and 6 rows. Both need 16 wires |
| Dials | 0 to 4, with or without push buttons |
| Screen | RA8875, 800 x 480 or 480 x 272 |
| A key on the screen | 40 to 160 pixels wide and high |
| Pages | 64, as long as the pictures fit in 8 MB. 60 different pictures of 72 x 72 pixels take about 0.7 MB |

## 1. Count the pins

You need one pin per row, one per column, two per dial, and one more per dial if it has a push button. On the Arduino Nano RP2040 Connect:

| Pins | Use on the V3 | Free for you? |
|---|---|---|
| D2 to D6 | columns | yes |
| D7 to D9 | rows | yes |
| D16 to D19 (A2 to A5) | dials | yes |
| D0, D1 | dial push buttons, if fitted | yes, if your dials have none |
| D10 | keeps the SD card reader of the screen board quiet | only if your screen board has no card reader |
| D11, D12, D13, D14, D15 | screen | no |
| D20, D21 (A6, A7) | nothing: they belong to the Wi-Fi chip | no |

That makes 14 pins, or 15 with D10. A 5 x 5 needs 10 for the keys, which leaves 4: two dials without push buttons.
10 x 6 and 8 x 8 need 16 for the keys alone, so they need a controller board with more pins than this one.

## 2. Wire it

- Each key sits between a column and a row, with a small signal diode, such as a 1N4148, that points to the row. The V3 is wired the same way, see [BUILD.md](BUILD.md).
- Dials: A and B to the two pins, the middle pin to GND. Push buttons: between the pin and GND.
- The key board and the case of this project are made for 5 x 3. For another size you draw your own. The screen sits behind the
  keys, so every key has to be in front of it: 5 x 5 on the same screen means smaller keys, or keys closer together.

## 3. Describe it

Everything is in [`firmware/MacDeck_Firmware/Board.h`](../firmware/MacDeck_Firmware/Board.h), explained line by line. A 5 x 5 changes these:

```cpp
#define BOARD_MODEL "Mac Deck 5x5"                    // any name of your own
const uint8_t PIN_ROWS[] = {D7, D8, D9, D0, D1};      // five pins: five rows
const uint8_t PIN_COLS[] = {D2, D3, D4, D5, D6};
#define BOARD_DIAL_BUTTONS "no"                       // D0 and D1 are rows now
#define BOARD_LAYOUT 120, 48, 560, 384, 84, 84        // where the keys are on the screen
```

The whole file is there as an example: [`boards/Example5x5.h`](../firmware/MacDeck_Firmware/boards/Example5x5.h). Copy it to make
yours. If something cannot work, such as too many keys or keys that do not fit the screen, building stops and says what.

Do give it a name of your own. The app offers its ready-made firmware only to a 5 x 3 deck called "Mac Deck V3".
You update your own deck by building again.

## 4. Build and flash

Install what [BUILD.md](BUILD.md) lists, then run this in `firmware/MacDeck_Firmware`:

```powershell
.\tools\build_and_flash.ps1 -Board boards\Example5x5.h
```

With `-NoFlash` it only builds, to `build\Example5x5.uf2`.
Never use **Repair the deck** in the app on a deck of your own: that puts the 5 x 3 firmware on it.

## 5. Line it up

Open the app. The setup guide starts by itself: it shows one colour per column, lets you move the squares until they match your
keys, and then has you press every key and turn every dial. The deck remembers the positions. (`MacDeck_Calibrate` is only for 5 x 3.)

## How pages behave

Pages belong to you, not to one size. A key keeps its place counted from the top left corner, so a 5 x 3 page shows in the top left of a
5 x 5. On a smaller deck the keys that do not fit stay in the page, and the app says how many there are. Templates move theirs into
the free places. A picture behind all keys is cut for the deck that is selected when you choose it.

## Try a size without building it

```bash
cd app/src-tauri
SIM_GRID="5 5 2" SIM_LAYOUT="120 48 560 384 84 84" python ../tools/sim_deck.py 7788
MACDECK_SIM=127.0.0.1:7788 cargo run --features sim      # in a second window
```

The numbers are columns, rows and dials, then the same six as in `BOARD_LAYOUT`.

## Another controller or screen

That is more work. The firmware uses both cores, the flash and the USB keyboard of the RP2040, and draws with the RA8875's own
commands (`Display.cpp`). Anything that speaks [PROTOCOL.md](../firmware/MacDeck_Firmware/PROTOCOL.md) works with the app, though: it only looks at what the deck says about itself.
