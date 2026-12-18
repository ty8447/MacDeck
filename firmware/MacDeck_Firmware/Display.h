#pragma once
#include "Config.h"
#include <FS.h>

bool displayBegin();
void displayBrightness(uint8_t level);

// Pixel streaming into a rectangle (absolute screen coordinates). Data is RGB565 big-endian.
void displayBlitBegin(int x, int y, int w, int h);
void displayBlitData(const uint8_t *data, size_t bytes);
void displayBlitEnd();
// Streams a whole rectangle from a file: the next part is read while the previous one is being sent.
bool displayBlitFile(fs::File &f, int x, int y, int w, int h);

void displayFillRect(int x, int y, int w, int h, uint16_t color);  // done by the display chip
void displayDefaultTile(int key);                                   // gray tile with the key number

void displayClear();
// One line of text in the middle of a rectangle, as large as fits, in the display chip's own font.
void displayText(int x, int y, int w, int h, const char *s, uint16_t color);                                                // whole screen black

// How far the i-th of n keys is from the first.
inline int along(int i, int n, int span) { return n < 2 ? 0 : (i * span + (n - 1) / 2) / (n - 1); }
// Top-left corner of a key on the screen.
inline int tileX(int key) { return layout.x0 + along(key % COLS, COLS, layout.spanX) - layout.w / 2; }
inline int tileY(int key) { return layout.y0 + along(key / COLS, ROWS, layout.spanY) - layout.h / 2; }
