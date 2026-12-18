#include "Storage.h"
#include "Display.h"
#include <LittleFS.h>

static char path[24];
const char *keyPath(int page, int key, bool anim, bool alt) {
  snprintf(path, sizeof path, "/p/%02d/%c%02d.%s", page, anim ? (alt ? 'b' : 'a') : (alt ? 'l' : 'k'), key, anim ? "anm" : "565");
  return path;
}
bool storageHasLook(int page, int key, bool alt) {
  return LittleFS.exists(keyPath(page, key, false, alt)) || LittleFS.exists(keyPath(page, key, true, alt));
}
static void ensurePageDir(int page) {
  char d[8];
  snprintf(d, sizeof d, "/p/%02d", page);
  if (!LittleFS.exists("/p")) LittleFS.mkdir("/p");
  if (!LittleFS.exists(d)) LittleFS.mkdir(d);
}
static void removeDir(const char *dir) {
  Dir d = LittleFS.openDir(dir);
  char p[40];
  while (d.next()) {
    snprintf(p, sizeof p, "%s/%s", dir, d.fileName().c_str());
    LittleFS.remove(p);
  }
  LittleFS.rmdir(dir);
}

bool storageBegin() {
  if (!LittleFS.begin()) return false;   // formats itself the first time
  if (LittleFS.exists("/img")) removeDir("/img");   // layout from firmware 0.1: icons now live per page
  return true;
}

uint32_t storageTotal() { FSInfo i; LittleFS.info(i); return i.totalBytes; }
uint32_t storageUsed() { FSInfo i; LittleFS.info(i); return i.usedBytes; }

bool storageSaveIcon(int page, int key, bool alt, uint16_t w, uint16_t h, const uint8_t *pixels) {
  ensurePageDir(page);
  LittleFS.remove(keyPath(page, key, true, alt));
  File f = LittleFS.open(keyPath(page, key, false, alt), "w");
  if (!f) return false;
  uint16_t hdr[2] = {w, h};
  size_t n = (size_t)w * h * 2;
  bool ok = f.write((const uint8_t *)hdr, 4) == 4 && f.write(pixels, n) == n;
  f.close();
  if (!ok) LittleFS.remove(keyPath(page, key, false, alt));   // never leave a half icon behind
  return ok;
}

bool storageDrawIcon(int page, int key, bool alt) {
  File f = LittleFS.open(keyPath(page, key, false, alt), "r");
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
  LittleFS.remove(keyPath(page, key, false, alt));
  LittleFS.remove(keyPath(page, key, true, alt));
}

void storageDeleteKey(int page, int key) {
  storageDeleteLook(page, key, false);
  storageDeleteLook(page, key, true);
}

void storageDeletePage(int page) {
  char d[8];
  snprintf(d, sizeof d, "/p/%02d", page);
  if (LittleFS.exists(d)) removeDir(d);
}

void storageDeleteAllPages() {
  for (int p = 0; p < PAGES; p++) storageDeletePage(p);
}

bool storageLoadActions(uint8_t actions[SLOTS][ACTION_MAX]) {
  memset(actions, 0, SLOTS * ACTION_MAX);
  File f = LittleFS.open("/actions.bin", "r");
  if (!f) return false;
  int n = f.read((uint8_t *)actions, SLOTS * ACTION_MAX);
  bool ok = n >= SLOT_DIAL_PRESS0 * ACTION_MAX;   // firmware before 0.4 had no slots for pushing dials: the rest stay empty
  f.close();
  if (!ok) memset(actions, 0, SLOTS * ACTION_MAX);
  return ok;
}

bool storageSaveActions(const uint8_t actions[SLOTS][ACTION_MAX]) {
  File f = LittleFS.open("/actions.bin", "w");
  if (!f) return false;
  bool ok = f.write((const uint8_t *)actions, SLOTS * ACTION_MAX) == SLOTS * ACTION_MAX;
  f.close();
  return ok;
}

static const char *actionPath(int page) { snprintf(path, sizeof path, "/a/%02d.bin", page); return path; }
bool storageLoadPageActions(int page, uint8_t actions[SLOTS][ACTION_MAX]) {
  memset(actions, 0, SLOTS * ACTION_MAX);
  File f = LittleFS.open(actionPath(page), "r");
  if (!f) return false;
  bool ok = f.read((uint8_t *)actions, SLOTS * ACTION_MAX) >= SLOT_MODE0 * ACTION_MAX;   // 0.10 had no other dial functions
  f.close();
  if (!ok) memset(actions, 0, SLOTS * ACTION_MAX);
  return ok;
}
bool storageSavePageActions(int page, const uint8_t actions[SLOTS][ACTION_MAX]) {
  if (!LittleFS.exists("/a")) LittleFS.mkdir("/a");
  File f = LittleFS.open(actionPath(page), "w");
  if (!f) return false;
  bool ok = f.write((const uint8_t *)actions, SLOTS * ACTION_MAX) == SLOTS * ACTION_MAX;
  f.close();
  if (!ok) LittleFS.remove(actionPath(page));
  return ok;
}

void storageDeleteActions() {
  LittleFS.remove("/actions.bin");
  if (LittleFS.exists("/a")) removeDir("/a");
}

bool storageLoadSettings(Settings &s) {
  File f = LittleFS.open("/settings.bin", "r");
  if (!f) return false;
  Settings t;
  bool ok = f.read((uint8_t *)&t, sizeof t) >= 3 && t.version == 1;   // older files are shorter: the rest keeps its default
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

bool storageLoadLayout(Layout &l) {
  File f = LittleFS.open("/layout.bin", "r");
  if (!f) return false;
  Layout t;
  bool ok = f.read((uint8_t *)&t, sizeof t) == sizeof t && layoutValid(t);
  f.close();
  if (ok) l = t;
  return ok;
}

bool storageSaveLayout(const Layout &l) {
  File f = LittleFS.open("/layout.bin", "w");
  if (!f) return false;
  bool ok = f.write((const uint8_t *)&l, sizeof l) == sizeof l;
  f.close();
  return ok;
}

bool storageSaveMeta(const uint8_t *data, uint32_t len) {
  File f = LittleFS.open("/meta.bin", "w");
  if (!f) return false;
  bool ok = f.write(data, len) == len;
  f.close();
  return ok;
}

uint32_t storageLoadMeta(uint8_t *dst, uint32_t max) {
  File f = LittleFS.open("/meta.bin", "r");
  if (!f) return 0;
  uint32_t n = f.read(dst, max);
  f.close();
  return n;
}
