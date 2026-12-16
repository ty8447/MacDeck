#pragma once
#include "Config.h"

// Reads the deck's own flash about six times faster (four data lines instead of one).
//
// The deck always STARTS in the slow mode every chip supports (see the boot2 note in MacDeck_Firmware.ino),
// then switches here once it is running. Every flash write drops back to the slow mode, so loop() calls
// flashFastKeep(). If the fast mode ever hung, the watchdog restart would skip it.
void flashFastBegin();      // tries the fast mode and keeps it only if it reads the same bytes
void flashFastKeep();       // cheap when nothing changed
uint32_t flashFastInfo();   // byte 0: status register 2, byte 1: 1 if fast mode is in use, byte 2: clock divider
