#pragma once
#include "Config.h"

// Which look a key shows now: true for the second one. Implemented in the sketch.
bool keyShowsAlt(int page, int key);
// Called after a frame was drawn, so a held key keeps its highlight. Implemented in the sketch.
void keyPainted(int key);

// On-deck animation playback, so a running animation costs the computer nothing.
// A .anm file is a list of frame records: delay_ms u16, x u16, y u16, w u16, h u16, then w*h RGB565
// big-endian pixels. Each record only holds the rectangle that changed since the previous frame
// (the app works that out). Frame 0 is the full image. After the last frame playback loops to frame 1.
bool animBegin(int page, int key, bool alt);                      // start a new, empty animation file
bool animAppend(int page, int key, bool alt, const uint8_t *rec, uint32_t len);
void animStartPage(int page);                           // play every animated key on this page
void animStartKey(int page, int key);                   // just one, if it has an animation
void animStopAll();
void animStop(int key);
void animTick();                                        // call from loop(): draws frames that are due
void animStats(uint32_t out[4]);      // since the last call: ms passed, frames drawn, pixels drawn, ms spent drawing
