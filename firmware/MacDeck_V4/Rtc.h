#pragma once
#include <Arduino.h>

// The clock chip on the main board (RV-3028-C7, I2C 0x52). It runs from 3.3 V, and from the battery while the deck is
// off. It keeps the time as seconds since 1970 (UTC) in a counter of its own.
bool rtcBegin();                      // false: no clock chip on this board
bool rtcFound();
bool rtcRead(uint32_t &unix);         // false: no chip, or it lost its power and does not know the time
void rtcWrite(uint32_t unix);
