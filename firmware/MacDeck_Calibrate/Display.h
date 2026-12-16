#pragma once
#include "Config.h"

bool displayBegin();
void displayBrightness(uint8_t level);

// Pixel streaming into a rectangle (absolute screen coordinates). Data is RGB565 big-endian.
void displayBlitBegin(int x, int y, int w, int h);
void displayBlitData(const uint8_t *data, size_t bytes);
void displayBlitEnd();

void displayFillRect(int x, int y, int w, int h, uint16_t color);  // done by the display chip
void displayDefaultTile(int key);
void displayText(int x, int y, const char *s, uint16_t color);       // 8x16 characters

inline int tileX(int key) { return (key % COLS) * TILE; }
inline int tileY(int key) { return (key / COLS) * TILE; }
