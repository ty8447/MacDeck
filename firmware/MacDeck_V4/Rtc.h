#pragma once
#include <Arduino.h>

// The clock chip on the main board: a BM8563 or PCF8563 (I2C 0x51), or on the first boards an RV-3028-C7 (0x52). It runs
// from 3.3 V, and from the battery while the deck is off. The time in it is UTC.
bool rtcBegin();                      // false: no clock chip on this board
bool rtcFound();
bool rtcRead(uint32_t &unix);         // false: no chip, or it lost its power and does not know the time
void rtcWrite(uint32_t unix);
