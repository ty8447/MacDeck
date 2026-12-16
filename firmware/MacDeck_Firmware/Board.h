#pragma once
#include <Arduino.h>
// ======================================================================================================
// YOUR DECK: everything that differs from one build to the next is in this file. The rest of the firmware
// and the app adapt by themselves: the deck tells the app its rows, columns and dials when it connects.
// How to make your own: docs/CUSTOM.md. An example with 5x5 keys: boards/Example5x5.h.
//
// Use D-names for pins: in this Arduino core a bare number is an RP2040 GPIO, which is something else.
// ======================================================================================================

// A name for this kind of deck. Change it if you change anything below: the app offers the ready-made
// firmware only to decks called "Mac Deck V3", and that one would not work on different wiring.
#define BOARD_MODEL "Mac Deck V3"

// ---- keys: one pin per row and one per column, as many as you like, up to 8 columns and 8 rows or 10 columns and 6 rows ----
// Each key connects its column to its row through a diode that points to the row.
const uint8_t PIN_ROWS[] = {D7, D8, D9};
const uint8_t PIN_COLS[] = {D2, D3, D4, D5, D6};

// ---- dials: 0 to 4 ----
#define BOARD_DIALS 2
// A and B of each dial; the middle pin goes to GND. D18/D19 are also the onboard I2C bus: never start Wire.
#define BOARD_DIAL_PINS {D16, D17}, {D18, D19}
// Push buttons of the dials, pressed = connected to GND: "yes", "no", or "optional" (the app asks). The V3
// boards were made for encoders without a switch. Who fits the version with one (Bourns PEC12R-...-S0024)
// wires it to these free pins and turns it on in the app. With "no", the pins are not used.
#define BOARD_DIAL_BUTTONS "optional"
#define BOARD_PUSH_PINS D0, D1

// ---- screen: an RA8875 board on the SPI pins (D11, D12, D13) ----
const uint8_t PIN_TFT_CS = D14, PIN_TFT_RST = D15;
#define PIN_SD_CS D10                      // an SD card reader on the same SPI pins has to be kept quiet. None: delete this line
const int SCREEN_W = 800, SCREEN_H = 480;  // or 480, 272

// Where the keys are on the screen until you line them up in the app, in pixels: middle of the first key (x, y), from
// there to the middle of the last column and of the last row, width and height of a key (40 to 160).
#define BOARD_LAYOUT 93, 91, 609, 296, 100, 100
