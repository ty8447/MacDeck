#pragma once
#include "Config.h"

// Freeze protection. A hardware watchdog restarts the deck if core 0 stops, or if core 1 (input)
// stops reporting in. Before it fires, the last step core 0 started is kept in a watchdog scratch
// register, which survives the restart. The next boot then runs in safe mode: USB alive, the step
// that froze skipped, and the step reported to the app in INFO.
enum Stage : uint8_t {
  ST_NONE = 0, ST_BOOT = 1, ST_KEYBOARD = 2, ST_DISPLAY = 3, ST_STORAGE = 4, ST_LOAD = 5, ST_DRAW = 6,
  ST_LOOP = 10, ST_PROTOCOL = 11, ST_INPUT = 12, ST_MESSAGE = 13, ST_SAVE = 14, ST_ANIM = 15, ST_FLASHFAST = 16, ST_NET = 17, ST_UPDATE = 18, ST_CORE1 = 20,
};

struct BootReport {
  bool froze;        // last run ended in a watchdog restart
  uint8_t stage;     // what core 0 was doing when it froze (Stage)
  uint8_t message;   // last message type being handled, if stage was a message
};

extern BootReport bootReport;
extern bool safeMode;

void healthBegin();                 // call first thing in setup()
void healthStage(uint8_t stage, uint8_t message = 0);
void healthCore1Beat();             // from loop1()
void healthFeed();                  // from loop(): feeds the watchdog only while core 1 is alive
void healthReboot(bool bootloader);
