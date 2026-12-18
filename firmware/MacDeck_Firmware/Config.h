#pragma once
#include <Arduino.h>

// Pins, keys, dials and screen are in Board.h. This file works out the rest.
#include "Board.h"
#define FW_VERSION "0.11.0"
#define PROTOCOL_VERSION 1

const int COLS = sizeof PIN_COLS, ROWS = sizeof PIN_ROWS, KEYS = COLS * ROWS, DIALS = BOARD_DIALS;
static_assert(ROWS <= (COLS > 8 ? 6 : 8) && COLS <= 10, "Board.h: at most 8 columns and 8 rows, or 10 columns and 6 rows");
static_assert(DIALS >= 0 && DIALS <= 4, "Board.h: at most 4 dials");
const bool DIALS_PUSH = BOARD_DIAL_BUTTONS[0] != 'n';
const int TILE = 160;                  // largest picture the buffers hold. What is drawn per key is in Layout
// Action slots: the keys, then from 16 on (or after the last key) left and right of each dial, then their pushes.
// From firmware 0.11 the other functions of the dials follow: for each dial three more, each left, right and push.
const int SLOT_DIAL0 = KEYS > 16 ? KEYS : 16, SLOT_DIAL_PRESS0 = SLOT_DIAL0 + DIALS * 2, SLOT_MODE0 = SLOT_DIAL_PRESS0 + DIALS, MODES = 4, SLOTS = SLOT_MODE0 + DIALS * (MODES - 1) * 3;
const int META_MAX = KEYS > 32 ? 32768 : KEYS > 15 ? 16384 : 8192;   // the app's list of what is on the deck grows with the keys
const int ACTION_MAX = 64;

// RA8875 limits measured on this board: register reads fail above ~4 MHz, pixel writes are clean at the 24 MHz setting.
const uint32_t SPI_REG_HZ = 4000000, SPI_PIXEL_HZ = 24000000;

// Where the keys are on the screen, lined up with the PCB cutouts by MacDeck_Calibrate, which writes
// this struct to /layout.bin, or by the app. The version also tells the grid apart, so a deck that gets firmware
// for another grid starts with the defaults of its Board.h.
const uint16_t LAYOUT_VERSION = COLS == 5 && ROWS == 3 ? 2 : 0x1000 | COLS << 4 | ROWS;
constexpr int16_t DEFAULT_LAYOUT[6] = {BOARD_LAYOUT};
static_assert(DEFAULT_LAYOUT[4] >= 40 && DEFAULT_LAYOUT[5] >= 40 && DEFAULT_LAYOUT[4] <= TILE && DEFAULT_LAYOUT[5] <= TILE, "Board.h: a key is 40 to 160 pixels wide and high");
static_assert(DEFAULT_LAYOUT[0] >= DEFAULT_LAYOUT[4] / 2 && DEFAULT_LAYOUT[0] + DEFAULT_LAYOUT[2] + (DEFAULT_LAYOUT[4] + 1) / 2 <= SCREEN_W, "Board.h: the keys do not fit the width of the screen");
static_assert(DEFAULT_LAYOUT[1] >= DEFAULT_LAYOUT[5] / 2 && DEFAULT_LAYOUT[1] + DEFAULT_LAYOUT[3] + (DEFAULT_LAYOUT[5] + 1) / 2 <= SCREEN_H, "Board.h: the keys do not fit the height of the screen");
struct Layout {
  uint16_t magic = 0x4C44, version = LAYOUT_VERSION;
  int16_t x0 = DEFAULT_LAYOUT[0], y0 = DEFAULT_LAYOUT[1];         // center of key 1
  int16_t spanX = DEFAULT_LAYOUT[2], spanY = DEFAULT_LAYOUT[3]; // first to last column / row, center to center
  int16_t w = DEFAULT_LAYOUT[4], h = DEFAULT_LAYOUT[5];         // one key
};
extern Layout layout;
bool layoutValid(const Layout &l);  // every key lies fully on the screen and fits the buffers

// Events from the input core (core 1) to core 0.
struct InputEvent {
  uint8_t kind;   // 0 key, 1 dial turned, 2 dial pushed
  uint8_t index;
  int8_t value;   // key and push: 1 down / 0 up. dial: clicks, + = right
};
