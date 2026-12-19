#include "Storage.h"
#include "Board.h"
#include "Display.h"
#include "Cache.h"
#include <LittleFS.h>
#include <SD_MMC.h>

fs::FS *pictureFs = &LittleFS;
static bool onChip;
bool storageOnChip() { return onChip; }
static char path[24];

const char *keyPath(int page, int key, bool anim, bool alt) {
  snprintf(path, sizeof path, "/p/%02d/%c%02d.%s", page, anim ? (alt ? 'b' : 'a') : (alt ? 'l' : 'k'), key, anim ? "anm" : "565");
  return path;
}
bool storageHasLook(int page, int key, bool alt) {
  return pictures.exists(keyPath(page, key, false, alt)) || pictures.exists(keyPath(page, key, true, alt));
}
void storagePageDir(int page) {
  char d[8];
  snprintf(d, sizeof d, "/p/%02d", page);
  if (!pictures.exists("/p")) pictures.mkdir("/p");
  if (!pictures.exists(d)) pictures.mkdir(d);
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
  // the micro SD card (or the storage chip of the first boards) is formatted the first time. Without it, the pictures go into the controller's own flash
  onChip = SD_MMC.setPins(board.sdClock, board.sdCommand, board.sdData[0], board.sdData[1], board.sdData[2], board.sdData[3])
        && SD_MMC.begin("/sdcard", false, true, SDMMC_FREQ_HIGHSPEED);
  pictureFs = onChip ? (fs::FS *)&SD_MMC : (fs::FS *)&LittleFS;
  return true;
}

uint64_t storageTotal() { return onChip ? SD_MMC.totalBytes() : LittleFS.totalBytes(); }
uint64_t storageUsed() { return onChip ? SD_MMC.usedBytes() : LittleFS.usedBytes(); }

bool storageSaveIcon(int page, int key, bool alt, uint16_t w, uint16_t h, const uint8_t *pixels) {
  storagePageDir(page);
  pictures.remove(keyPath(page, key, true, alt));
  picForget(keyPath(page, key, true, alt));
  picForget(keyPath(page, key, false, alt));
  File f = pictures.open(keyPath(page, key, false, alt), "w");
  if (!f) return false;
  uint16_t hdr[2] = {w, h};
  size_t n = (size_t)w * h * 2;
  bool ok = f.write((const uint8_t *)hdr, 4) == 4 && f.write(pixels, n) == n;
  f.close();
  if (!ok) pictures.remove(keyPath(page, key, false, alt));
  return ok;
}

bool storageDrawIcon(int page, int key, bool alt) {
  File f = picOpen(keyPath(page, key, false, alt));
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
  pictures.remove(keyPath(page, key, false, alt));
  picForget(keyPath(page, key, false, alt));
  pictures.remove(keyPath(page, key, true, alt));
  picForget(keyPath(page, key, true, alt));
}
void storageDeleteKey(int page, int key) { storageDeleteLook(page, key, false); storageDeleteLook(page, key, true); }
void storageDeletePage(int page) {
  char d[8];
  snprintf(d, sizeof d, "/p/%02d", page);
  if (pictures.exists(d)) removeDir(pictures, d);
  picForgetAll();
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
  File f = pictures.open("/meta.bin", "w");   // next to the pictures it describes
  if (!f) return false;
  bool ok = f.write(data, len) == len;
  f.close();
  return ok;
}
uint32_t storageLoadMeta(uint8_t *dst, uint32_t max) {
  File f = pictures.open("/meta.bin", "r");
  if (!f) return 0;
  uint32_t n = f.read(dst, max);
  f.close();
  return n;
}
