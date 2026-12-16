#pragma once
#include <Arduino.h>

// Mac Deck V3 mainboard wiring. D-names on purpose: in the Philhower core a bare number is an RP2040 GPIO.
#define FW_VERSION "0.6.0"
#define PROTOCOL_VERSION 1

const uint8_t PIN_TFT_CS = D14, PIN_TFT_RST = D15, PIN_SD_CS = D10;
const uint8_t PIN_ROWS[3] = {D7, D8, D9};
const uint8_t PIN_COLS[5] = {D2, D3, D4, D5, D6};
const uint8_t PIN_ENC[2][2] = {{D16, D17}, {D18, D19}};  // D18/D19 are also the onboard I2C bus: never start Wire

// Push buttons of the dials, pressed = connected to GND. The V3 boards were made for encoders without a
// switch. Anyone who fits the version with one (Bourns PEC12R-...-S0024) wires it to these free pins and
// turns it on in the app. A later board changes this block and BOARD_MODEL, and the app adapts by itself.
#define BOARD_MODEL "Mac Deck V3"
#define BOARD_DIAL_BUTTONS "optional"   // "yes", "no" or "optional" (the app asks)
const uint8_t PIN_DIAL_SW[2] = {D0, D1};

const int COLS = 5, ROWS = 3, KEYS = COLS * ROWS, DIALS = 2;
const int TILE = 160;                  // largest picture the buffers hold. What is drawn per key is in Layout
const int SLOT_DIAL0 = 16, SLOTS = 22;  // action slots: 0-14 keys, 16/17 dial 1 left/right, 18/19 dial 2
const int SLOT_DIAL_PRESS0 = 20;        // 20/21 pushing dial 1 / 2
const int ACTION_MAX = 64;

// RA8875 limits measured on this board: register reads fail above ~4 MHz, pixel writes are clean at the 24 MHz setting.
const uint32_t SPI_REG_HZ = 4000000, SPI_PIXEL_HZ = 24000000;

// Where the keys are on the screen, lined up with the PCB cutouts by MacDeck_Calibrate, which writes
// this struct to /layout.bin. The defaults are from the first deck.
struct Layout {
  uint16_t magic = 0x4C44, version = 2;
  int16_t x0 = 93, y0 = 91;         // centre of key 1
  int16_t spanX = 609, spanY = 296; // first to last column / row, centre to centre
  int16_t w = 100, h = 100;         // one key
};
extern Layout layout;
bool layoutValid(const Layout &l);  // every key lies fully on the screen and fits the buffers

// Events from the input core (core 1) to core 0.
struct InputEvent {
  uint8_t kind;   // 0 key, 1 dial turned, 2 dial pushed
  uint8_t index;
  int8_t value;   // key and push: 1 down / 0 up. dial: clicks, + = right
};
