#pragma once
#include <FS.h>

// Pictures on a micro SD card are copied into PSRAM while the deck is idle, a little at a time, so that a slow card never
// slows down drawing. With the pictures in the controller's own flash, which is fast already, nothing is copied.
//   picOpen    a picture to read: from PSRAM once it is copied, else straight from the storage, as before
//   picForget  call when a picture is written or deleted
//   picIdle    call from loop(): copies up to 8 KB, a millisecond or two even on a slow card, the pictures of the page on the screen first
File picOpen(const char *path);
void picForget(const char *path);
void picForgetAll();
void picIdle(int page);
void picStats(uint32_t out[3]);        // bytes in PSRAM, pictures in PSRAM, pictures read from PSRAM since the start
