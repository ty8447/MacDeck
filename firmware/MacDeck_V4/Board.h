#pragma once
#include "Config.h"

// What this board has, from the layout.json that the board maker wrote for it. The app sends that file once over USB
// (SET_BOARD); it is kept in /board.json in the controller's own flash. Until then the deck has no screen and no keys,
// but USB works, so the app can send it.
struct ChipPin {
  uint8_t chip = 0;    // I2C address of the chip, 0 for none
  uint8_t bit = 0;     // 0 to 15
  bool set() const { return chip != 0; }
};
struct Timing {        // of the screen, in pixel clocks and lines
  uint32_t pclk;
  uint16_t hPulse, hBack, hFront, vPulse, vBack, vFront;
  bool pclkFalling;
};
struct Board {
  bool ok = false;
  float inches = 0;
  int width = 0, height = 0, pins = 0;
  int cols = 0, rows = 0, dials = 0;
  Timing timing{};
  int chips = 0;
  uint8_t chip[MAX_CHIPS] = {0};
  ChipPin key[MAX_KEYS];
  ChipPin dialA[MAX_DIALS], dialB[MAX_DIALS], dialPush[MAX_DIALS];
  int keysChanged = 47;                   // GPIO that the key chips pull low when anything changes
  ChipPin charging, usb, screenOn;        // on the PCA9536 next to the charger
  int sdClock = 43, sdCommand = 44, sdData[4] = {4, 12, 11, 6};
  int panels = 0;
  int16_t panel[MAX_PANELS][4];           // cutouts for information: left, top, width, height
  Layout layout{};
};
extern Board board;

bool boardLoad();                               // from /board.json
bool boardParse(const char *json, size_t len, Board &b, const char **why);
bool boardSave(const char *json, size_t len);   // checks it first
