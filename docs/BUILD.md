# Building a Mac Deck

How it works: a 5 inch screen lies under a board with 15 cut-outs. Clear key caps press on tiny switches around each
cut-out, so each key shows its part of the screen. An Arduino draws the pictures and reads keys and dials.

## Parts

| Part | Number | Notes |
|---|---|---|
| Arduino Nano RP2040 Connect | 1 | with headers; the firmware uses its 16 MB flash chip |
| 5 inch TFT, 800x480, with an RA8875 driver board | 1 | connected by SPI, for example Adafruit's RA8875 board |
| Button board V3 | 1 | [Gerber files](../hardware/v3/button-board), order as a 2-layer board |
| Main board V3 | 1 | [Gerber files](../hardware/v3/main-board), order as a 2-layer board. Or wire it by hand, see below |
| Switch Omron B3U-1000P-B | 60 | 4 around each key, wired together |
| Diode, SOD-523 | 15 | one per key |
| Dial Bourns PEC12R-4215F-N0024 | 2 | without a push button. With one: PEC12R-4230F-S0024, see below |
| Flat cable connector Würth 68611614422, 16 pins | 1 on each board | and a matching 16 pin flat cable |
| Case | 1 | [STL file](../hardware/v3/case): a tray and a front |
| Key caps | 15 | clear. Their design is not in this repository yet |

The numbers come from the 3D models of the boards. Check them against the board before you order.

## Wiring

This is what the main board connects. You can also wire it by hand.

| Arduino pin | Goes to |
|---|---|
| D7, D8, D9 | key rows 1, 2, 3 |
| D2, D3, D4, D5, D6 | key columns 1 to 5 |
| D16 (A2), D17 (A3) | dial 1, A and B |
| D18 (A4), D19 (A5) | dial 2, A and B |
| D0, D1 | push button of dial 1 and 2, if fitted; the other side to GND |
| D14 (A0) | screen CS |
| D15 (A1) | screen RST |
| D13, D11, D12 | screen SCK, MOSI, MISO |
| D10 | CS of an SD card reader, not used by this firmware |
| GND | screen GND and the middle pin of both dials |

Power the screen as its maker says. Nothing needs resistors: the firmware uses the ones in the controller. It pulls one row to
GND at a time and looks which columns follow, so each diode points from the column to the row.

## Putting it together

1. Solder the button board: switches and diodes first, then the cable connector and the dials.
2. Put the firmware on the controller ([how](INSTALL.md#a-new-controller-without-firmware)) and connect the screen alone. It should light up.
3. Connect the button board. In the app, *Deck settings > Test keys and dials* shows every press.
4. Lay the screen under the cut-outs and close the case.
5. *Deck settings > Line up the screen* moves the pictures until they sit in the cut-outs.

If a dial turns the wrong way, tick *Reverse this dial* instead of swapping wires.

## Building the firmware yourself

With the Arduino IDE installed, add the board package "Raspberry Pi Pico/RP2040" by Earle Philhower and the libraries
Adafruit RA8875 and WiFiNINA. Then run `firmware/MacDeck_Firmware/tools/build_and_flash.ps1`. Do not use the Upload button of the
IDE: this board's flash chip needs a setting that only the script gives ([why](../firmware/MacDeck_Firmware/MacDeck_Firmware.ino)).

For other pins or another number of keys or dials, see [CUSTOM.md](CUSTOM.md): all of it is in `firmware/MacDeck_Firmware/Board.h`, and the app adapts.
