#pragma once
#include "Config.h"

// Freeze protection. The watchdog restarts the deck if the main loop stops. The last step it started is kept in memory
// that survives the restart; the next start then runs in safe mode: USB alive, that step skipped, and the step reported
// to the app in INFO.
enum Stage : uint8_t {
  ST_NONE = 0, ST_BOOT = 1, ST_KEYBOARD = 2, ST_DISPLAY = 3, ST_STORAGE = 4, ST_LOAD = 5, ST_DRAW = 6,
  ST_LOOP = 10, ST_PROTOCOL = 11, ST_INPUT = 12, ST_MESSAGE = 13, ST_SAVE = 14, ST_ANIM = 15, ST_NET = 17, ST_UPDATE = 18, ST_BLE = 19,
};
struct BootReport { bool froze; uint8_t stage, message; };
extern BootReport bootReport;
extern bool safeMode;

void healthBegin();
void healthStage(uint8_t stage, uint8_t message = 0);
void healthFeed();
void healthReboot(bool bootloader);
