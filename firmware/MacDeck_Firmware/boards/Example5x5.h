#pragma once
#include <Arduino.h>
// An example: 5 rows of 5 keys on the same screen and controller, and 2 dials without push buttons.
// Nobody has built this one yet. Build it with:  tools\build_and_flash.ps1 -Board boards\Example5x5.h
// What each line means is explained in Board.h.
#define BOARD_MODEL "Mac Deck 5x5"
const uint8_t PIN_ROWS[] = {D7, D8, D9, D0, D1};
const uint8_t PIN_COLS[] = {D2, D3, D4, D5, D6};
#define BOARD_DIALS 2
#define BOARD_DIAL_PINS {D16, D17}, {D18, D19}
#define BOARD_DIAL_BUTTONS "no"            // D0 and D1 are rows here
const uint8_t PIN_TFT_CS = D14, PIN_TFT_RST = D15;
const int SCREEN_W = 800, SCREEN_H = 480;
#define BOARD_LAYOUT 120, 48, 560, 384, 84, 84
