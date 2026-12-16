#pragma once
#include <Arduino.h>

// Mac Deck V3 mainboard wiring. D-names on purpose: in the Philhower core a bare number is an RP2040 GPIO.
#define FW_VERSION "0.2.0"
#define PROTOCOL_VERSION 1

const uint8_t PIN_TFT_CS = D14, PIN_TFT_RST = D15, PIN_SD_CS = D10;
const uint8_t PIN_ROWS[3] = {D7, D8, D9};
const uint8_t PIN_COLS[5] = {D2, D3, D4, D5, D6};
const uint8_t PIN_ENC[2][2] = {{D16, D17}, {D18, D19}};  // D18/D19 are also the onboard I2C bus: never start Wire

const int COLS = 5, ROWS = 3, KEYS = COLS * ROWS, DIALS = 2;
const int TILE = 160;                  // the 800x480 panel split into 5x3 squares
const int SLOT_DIAL0 = 16, SLOTS = 20;  // action slots: 0-14 keys, 16/17 dial 1 left/right, 18/19 dial 2
const int ACTION_MAX = 64;

// RA8875 limits measured on this board: register reads fail above ~4 MHz, pixel writes are clean at the 24 MHz setting.
const uint32_t SPI_REG_HZ = 4000000, SPI_PIXEL_HZ = 24000000;

// Events from the input core (core 1) to core 0.
struct InputEvent {
  uint8_t kind;   // 0 key, 1 dial
  uint8_t index;
  int8_t value;   // key: 1 down / 0 up. dial: clicks, + = right
};
