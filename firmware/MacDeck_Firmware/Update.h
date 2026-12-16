#pragma once
#include "Config.h"

// Safe firmware updates. The app sends the new firmware as a file, which is checked before anything is
// touched. The running firmware is kept next to it. Copying to the program area is done by the small OTA
// stage in front of every build (part of the arduino-pico core): it starts over if the power fails halfway.
// The first run of new firmware is a trial: it schedules its own replacement by the old one before doing
// anything else, and cancels that only once it has worked with the app for a while. A crash, a freeze or a
// power cut before then brings the old firmware back.
bool updateStart(uint32_t size, uint32_t crc);              // false: no room
bool updateData(uint32_t offset, const uint8_t *p, uint32_t len);
bool updateFinish();                                        // checks, keeps the old version, schedules the copy
void updateBoot();                                          // first thing in setup() after healthBegin()
void updateTick(bool healthy);                              // from loop()
void updateAppSeen();                                       // the app said HELLO
bool updateRolledBack();                                    // this start follows a failed update
bool updateOnTrial();
