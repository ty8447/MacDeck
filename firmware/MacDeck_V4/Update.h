#pragma once
#include "Config.h"

// Safe firmware updates, with the two program areas of the ESP32. The app sends the new firmware, which goes into the
// area that does not run; it is checked before the deck switches to it. The first run of new firmware is a trial: the
// bootloader takes the old one back unless the new one confirms itself, which it does only once it has worked with the
// app for a while. A crash, a freeze or a power cut before then brings the old firmware back.
bool updateStart(uint32_t size, uint32_t crc);              // false: no room
bool updateData(uint32_t offset, const uint8_t *p, uint32_t len);
bool updateFinish();                                        // checks and switches; restart to run it
void updateBoot();
void updateTick(bool healthy);
void updateAppSeen();
bool updateRolledBack();
bool updateOnTrial();
