#include "Anim.h"
#include "Storage.h"
#include "Display.h"
#include <LittleFS.h>

struct Player {
  File f;
  bool on = false;
  uint32_t due = 0;
  uint32_t loopAt = 0;   // file offset of frame 1, where playback restarts
};
static Player players[KEYS];
static uint32_t statFrames, statPixels, statBusy, statSince;

bool animBegin(int page, int key, bool alt) {
  storageDeleteLook(page, key, alt);
  char d[8];
  snprintf(d, sizeof d, "/p/%02d", page);
  if (!LittleFS.exists("/p")) LittleFS.mkdir("/p");
  if (!LittleFS.exists(d)) LittleFS.mkdir(d);
  File f = LittleFS.open(keyPath(page, key, true, alt), "w");
  if (!f) return false;
  f.close();
  return true;
}

bool animAppend(int page, int key, bool alt, const uint8_t *rec, uint32_t len) {
  File f = LittleFS.open(keyPath(page, key, true, alt), "a");
  if (!f) return false;
  bool ok = f.write(rec, len) == len;
  f.close();
  return ok;
}

void animStop(int key) {
  if (players[key].on) players[key].f.close();
  players[key].on = false;
}

void animStopAll() {
  for (int k = 0; k < KEYS; k++) animStop(k);
}

// Draws the next frame of one key. Returns false if the file is unusable.
static bool drawFrame(int key) {
  Player &p = players[key];
  uint16_t h[5];
  if (p.f.read((uint8_t *)h, 10) != 10) {           // end of file: loop
    if (!p.loopAt) return false;
    p.f.seek(p.loopAt);
    if (p.f.read((uint8_t *)h, 10) != 10) return false;
  }
  uint16_t delayMs = h[0], x = h[1], y = h[2], w = h[3], hh = h[4];
  if (!w || !hh || x + w > layout.w || y + hh > layout.h) return false;
  uint32_t t0 = micros();
  bool ok = displayBlitFile(p.f, tileX(key) + x, tileY(key) + y, w, hh);
  statFrames++;
  statPixels += (uint32_t)w * hh;
  statBusy += micros() - t0;
  keyPainted(key);
  if (!p.loopAt) p.loopAt = p.f.position();       // just finished frame 0
  p.due = millis() + (delayMs < 15 ? 15 : delayMs);
  return ok;
}

void animStartKey(int page, int k) {
  animStop(k);
  File f = LittleFS.open(keyPath(page, k, true, keyShowsAlt(page, k)), "r");
  if (!f) return;
  if (f.size() < 10) { f.close(); return; }
  players[k].f = f;
  players[k].on = true;
  players[k].loopAt = 0;
  displayFillRect(tileX(k), tileY(k), layout.w, layout.h, 0);
  if (!drawFrame(k)) animStop(k);
}

void animStartPage(int page) {
  for (int k = 0; k < KEYS; k++) animStartKey(page, k);
}

void inputService();   // in the sketch: keys and dials go before the next picture
void animTick() {
  uint32_t now = millis();
  for (int k = 0; k < KEYS; k++) {
    Player &p = players[k];
    if (p.on && (int32_t)(now - p.due) >= 0) { if (!drawFrame(k)) animStop(k); inputService(); }
  }
}

void animStats(uint32_t out[4]) {
  uint32_t now = millis();
  out[0] = now - statSince; out[1] = statFrames; out[2] = statPixels; out[3] = statBusy / 1000;
  statSince = now;
  statFrames = statPixels = statBusy = 0;
}
