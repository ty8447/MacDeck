#pragma once
#include <Arduino.h>

// The optional blocks on the I2C wires, each looked for at power-on: light and hand sensor (APDS-9960, 0x39),
// temperature and humidity (SHT40, 0x44), key buzz (DRV2605L, 0x5A) and the status light on the fourth pin of the
// PCA9536. A deck without them works as before.
void extrasBegin();
void extrasPoll(bool linked, bool charging);
void extrasSettings(uint8_t buzz, bool autoLight, uint8_t dimMinutes);
void extrasBrightness(uint8_t level);     // what the user set: the sensor scales it to the room
void extrasPressed();                     // a key or dial: buzz, and wake the screen
bool extrasHasSensor();
bool extrasHasClimate();
bool extrasHasBuzz();
bool extrasClimate(float &celsius, float &humidity);   // false until there is a reading
int extrasLux();                          // a rough figure, or -1
bool extrasHand();                        // a hand is near
