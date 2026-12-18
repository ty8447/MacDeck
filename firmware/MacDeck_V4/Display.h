#pragma once
#include "Config.h"
#include <FS.h>

// The screen hangs straight off the controller (16-bit RGB), and the picture lives in a frame buffer in PSRAM that the
// controller sends out by itself. Drawing is writing into that buffer: no waiting for the screen.
bool displayBegin();
void displayBrightness(uint8_t level);

// Pixel streaming into a rectangle (screen coordinates). Data is RGB565 big-endian, as the app sends it.
void displayBlitBegin(int x, int y, int w, int h);
void displayBlitData(const uint8_t *data, size_t bytes);
void displayBlitEnd();
bool displayBlitFile(fs::File &f, int x, int y, int w, int h);

void displayFillRect(int x, int y, int w, int h, uint16_t color);
void displayDefaultTile(int key);       // gray tile with the key number
void displayClear();
// One line of text in the middle of a rectangle, as large as fits.
void displayText(int x, int y, int w, int h, const char *s, uint16_t color);
// Text at a size: 1 is 6 x 8 pixels a letter.
void displayTextAt(int x, int y, int size, const char *s, uint16_t color);
// A round clock face with two hands.
void displayClockFace(int x, int y, int w, int h, int hour, int minute);

inline int along(int i, int n, int span) { return n < 2 ? 0 : (i * span + (n - 1) / 2) / (n - 1); }
inline int tileX(int key) { return layout.x0 + along(key % COLS, COLS, layout.spanX) - layout.w / 2; }
inline int tileY(int key) { return layout.y0 + along(key / COLS, ROWS, layout.spanY) - layout.h / 2; }
