#pragma once
#include "Config.h"

// The start-up picture: the keys light up one after another in the colors of the logo, the logo appears in the middle
// with a ring of light running outwards, and everything goes dark for the first page.
const int BOOT_FRAMES = 44, BOOT_FRAME_MS = 33;   // 1.5 s

// One frame. `paint` fills a rectangle inside a key: key, x, y, width, height, RGB565 color. Only what changed since the
// frame before is painted. No Arduino calls in here, so tools/boot_preview.cpp can draw it on a computer.
void bootFrame(int frame, int cols, int rows, int w, int h, void (*paint)(int key, int x, int y, int w, int h, uint16_t color));
