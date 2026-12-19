#pragma once
#include <Arduino.h>

// Mac Deck V4: one firmware for every size the board maker makes. What a board has (screen, keys, dials and where
// each one is wired) comes from the board maker's layout.json, which the app sends once over USB (Board.h).
#define FW_VERSION "0.16.0"
#define BOARD_MODEL "Mac Deck V4"
#define PROTOCOL_VERSION 1

const int MAX_KEYS = 64, MAX_DIALS = 6, MAX_CHIPS = 5, MAX_PANELS = 8;
const int TILE = 160;                  // largest key picture the buffers hold
const int MODES = 4;                   // functions of a dial that a key switches on the deck alone
const int ACTION_MAX = 64;
const int PAGES = 64;
const int META_MAX = 32768;            // the app's list of what is on the deck

// Action slots, numbered as the app numbers them: the keys, then from 16 on (or after the last key) left and right of
// each dial, then their pushes, then for each dial three more functions, each left, right and push.
extern int KEYS, DIALS, COLS, ROWS, SLOT_DIAL0, SLOT_DIAL_PRESS0, SLOT_MODE0, SLOTS;
const int MAX_SLOTS = MAX_KEYS + MAX_DIALS * 3 + MAX_DIALS * (MODES - 1) * 3;

// Where the keys are on the screen: center of key 1, first to last column and row (center to center), size of a key.
struct Layout {
  int16_t x0, y0, spanX, spanY, w, h;
};
extern Layout layout;
extern int SCREEN_W, SCREEN_H;
bool layoutValid(const Layout &l);

// Events from the input task to the main loop.
struct InputEvent {
  uint8_t kind;   // 0 key, 1 dial turned, 2 dial pushed
  uint8_t index;
  int8_t value;   // key and push: 1 down / 0 up. dial: clicks, + = right
};
