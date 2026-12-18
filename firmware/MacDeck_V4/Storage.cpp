#include "Storage.h"
#include "Board.h"
#include "Display.h"
#include <LittleFS.h>
#include <SD_MMC.h>

fs::FS &pictures = SD_MMC;
static char path[24];

const char *keyPath(int page, int key, bool anim, bool alt) {
  snprintf(path, sizeof path, "/p/%02d/%c%02d.%s", page, anim ? (alt ? 'b' : 'a') : (alt ? 'l' : 'k'), key, anim ? "anm" : "565");
  return path;
}
bool storageHasLook(int page, int key, bool alt) {
  return SD_MMC.exists(keyPath(page, key, false, alt)) || SD_MMC.exists(keyPath(page, key, true, alt));
}
void storagePageDir(int page) {
  char d[8];
  snprintf(d, sizeof d, "/p/%02d", page);
  if (!SD_MMC.exists("/p")) SD_MMC.mkdir("/p");
  if (!SD_MMC.exists(d)) SD_MMC.mkdir(d);
}
static void removeDir(fs::FS &fs, const char *dir) {
  File d = fs.open(dir);
  if (!d) return;
  char p[48];
  for (File f = d.openNextFile(); f; f = d.openNextFile()) {
    snprintf(p, sizeof p, "%s/%s", dir, f.name());
    f.close();
    fs.remove(p);
  }
  d.close();
  fs.rmdir(dir);
}

bool smallBegin() { return LittleFS.begin(true); }

bool storageBegin() {
  if (!board.ok) return false;
  if (!SD_MMC.setPins(board.sdClock, board.sdCommand, board.sdData[0], board.sdData[1], board.sdData[2], board.sdData[3])) return false;
  // formats itself the first time
  return SD_MMC.begin("/sdcard", false, true, SDMMC_FREQ_HIGHSPEED);
}

uint64_t storageTotal() { return SD_MMC.totalBytes(); }
uint64_t storageUsed() { return SD_MMC.usedBytes(); }

bool storageSaveIcon(int page, int key, bool alt, uint16_t w, uint16_t h, const uint8_t *pixels) {
  storagePageDir(page);
  SD_MMC.remove(keyPath(page, key, true, alt));
  File f = SD_MMC.open(keyPath(page, key, false, alt), "w");
  if (!f) return false;
  uint16_t hdr[2] = {w, h};
  size_t n = (size_t)w * h * 2;
  bool ok = f.write((const uint8_t *)hdr, 4) == 4 && f.write(pixels, n) == n;
  f.close();
  if (!ok) SD_MMC.remove(keyPath(page, key, false, alt));
  return ok;
}

bool storageDrawIcon(int page, int key, bool alt) {
  File f = SD_MMC.open(keyPath(page, key, false, alt), "r");
  if (!f) return false;
  uint16_t hdr[2];
  if (f.read((uint8_t *)hdr, 4) != 4 || hdr[0] == 0 || hdr[1] == 0 || hdr[0] > layout.w || hdr[1] > layout.h) { f.close(); return false; }
  int w = hdr[0], h = hdr[1];
  if (w < layout.w || h < layout.h) displayFillRect(tileX(key), tileY(key), layout.w, layout.h, 0);
  bool ok = displayBlitFile(f, tileX(key) + (layout.w - w) / 2, tileY(key) + (layout.h - h) / 2, w, h);
  f.close();
  return ok;
}

void storageDeleteLook(int page, int key, bool alt) {
  SD_MMC.remove(keyPath(page, key, false, alt));
  SD_MMC.remove(keyPath(page, key, true, alt));
}
void storageDeleteKey(int page, int key) { storageDeleteLook(page, key, false); storageDeleteLook(page, key, true); }
void storageDeletePage(int page) {
  char d[8];
  snprintf(d, sizeof d, "/p/%02d", page);
  if (SD_MMC.exists(d)) removeDir(SD_MMC, d);
}
void storageDeleteAllPages() { for (int p = 0; p < PAGES; p++) storageDeletePage(p); }

static const char *actionPath(int page) { snprintf(path, sizeof path, "/a/%02d.bin", page); return path; }
bool storageLoadPageActions(int page, ActionTable &actions) {
  memset(actions, 0, sizeof actions);
  File f = LittleFS.open(actionPath(page), "r");
  if (!f) return false;
  bool ok = f.read((uint8_t *)actions, SLOTS * ACTION_MAX) == SLOTS * ACTION_MAX;
  f.close();
  if (!ok) memset(actions, 0, sizeof actions);
  return ok;
}
bool storageSavePageActions(int page, const ActionTable &actions) {
  if (!LittleFS.exists("/a")) LittleFS.mkdir("/a");
  File f = LittleFS.open(actionPath(page), "w");
  if (!f) return false;
  bool ok = f.write((const uint8_t *)actions, SLOTS * ACTION_MAX) == SLOTS * ACTION_MAX;
  f.close();
  if (!ok) LittleFS.remove(actionPath(page));
  return ok;
}
void storageDeleteActions() { if (LittleFS.exists("/a")) removeDir(LittleFS, "/a"); }

bool storageLoadSettings(Settings &s) {
  File f = LittleFS.open("/settings.bin", "r");
  if (!f) return false;
  Settings t;
  bool ok = f.read((uint8_t *)&t, sizeof t) >= 5 && t.version == 1;
  f.close();
  if (ok) s = t;
  return ok;
}
bool storageSaveSettings(const Settings &s) {
  File f = LittleFS.open("/settings.bin", "w");
  if (!f) return false;
  bool ok = f.write((const uint8_t *)&s, sizeof s) == sizeof s;
  f.close();
  return ok;
}
bool storageSaveMeta(const uint8_t *data, uint32_t len) {
  File f = SD_MMC.open("/meta.bin", "w");   // next to the pictures it describes
  if (!f) return false;
  bool ok = f.write(data, len) == len;
  f.close();
  return ok;
}
uint32_t storageLoadMeta(uint8_t *dst, uint32_t max) {
  File f = SD_MMC.open("/meta.bin", "r");
  if (!f) return 0;
  uint32_t n = f.read(dst, max);
  f.close();
  return n;
}
