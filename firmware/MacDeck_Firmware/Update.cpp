#include "Update.h"
#include "Health.h"
#include <LittleFS.h>
#include <PicoOTA.h>

extern char __flash_binary_end;
static const char *NEW = "/fw/new.bin", *PREV = "/fw/prev.bin", *TRIAL = "/fw/trial", *COMMAND = "/otacommand.bin";
static const uint32_t STUB = 0x3000;             // boot code and OTA stage: the part that must never be half written
static const uint32_t MAX_SIZE = 2 * 1024 * 1024;
static File incoming;
static uint32_t wantSize, wantCrc, gotSize;
static bool trial = false, rolledBack = false, appSeen = false;
static uint8_t buf[4096];

static uint32_t crcAdd(uint32_t c, const uint8_t *p, uint32_t n) {
  while (n--) {
    c ^= *p++;
    for (int i = 0; i < 8; i++) c = c & 1 ? c >> 1 ^ 0xEDB88320 : c >> 1;
  }
  return c;
}

// Is this file what runs now?
static bool isRunning(const char *name) {
  File f = LittleFS.open(name, "r");
  if (!f) return false;
  const uint8_t *flash = (const uint8_t *)XIP_BASE;
  bool same = f.size() > STUB;
  for (uint32_t at = 0; same;) {
    int n = f.read(buf, sizeof buf);
    if (n <= 0) { same = at == f.size(); break; }
    same = !memcmp(buf, flash + at, n);
    at += n;
    watchdog_update();
  }
  f.close();
  return same;
}

static bool schedule(const char *name) {
  picoOTA.begin();
  return picoOTA.addFile(name) && picoOTA.commit();
}

static void cleanUp() {
  LittleFS.remove(COMMAND);       // first: without it nothing is copied at the next start
  LittleFS.remove(TRIAL);
  LittleFS.remove(NEW);
  LittleFS.remove(PREV);
}

bool updateStart(uint32_t size, uint32_t crc) {
  if (trial || size <= STUB || size > MAX_SIZE) return false;
  if (incoming) incoming.close();
  cleanUp();
  uint32_t own = (uint32_t)(&__flash_binary_end - (char *)XIP_BASE);
  FSInfo i;
  LittleFS.info(i);
  if (i.totalBytes - i.usedBytes < size + own + 65536) return false;
  if (!LittleFS.exists("/fw")) LittleFS.mkdir("/fw");
  incoming = LittleFS.open(NEW, "w");
  wantSize = size; wantCrc = crc; gotSize = 0;
  return (bool)incoming;
}

bool updateData(uint32_t offset, const uint8_t *p, uint32_t len) {
  if (!incoming || offset != gotSize || offset + len > wantSize) return false;
  if (incoming.write(p, len) != len) return false;
  gotSize += len;
  return true;
}

bool updateFinish() {
  if (!incoming) return false;
  incoming.close();
  bool ok = gotSize == wantSize;
  File f = LittleFS.open(NEW, "r");
  ok = ok && f && f.size() == wantSize;
  uint32_t crc = 0xFFFFFFFF;
  for (uint32_t at = 0; ok && at < wantSize;) {
    int n = f.read(buf, sizeof buf);
    if (n <= 0) { ok = false; break; }
    // the stage that does the copying must be the same: then those blocks are skipped, not rewritten
    if (at < STUB) ok = !memcmp(buf, (const uint8_t *)XIP_BASE + at, min((uint32_t)n, STUB - at));
    crc = crcAdd(crc, buf, n);
    at += n;
    watchdog_update();
  }
  if (f) f.close();
  ok = ok && ~crc == wantCrc;

  uint32_t own = (uint32_t)(&__flash_binary_end - (char *)XIP_BASE);
  if (ok) {
    File k = LittleFS.open(PREV, "w");
    for (uint32_t at = 0; k && at < own; at += sizeof buf) {
      uint32_t n = min(own - at, (uint32_t)sizeof buf);
      memcpy(buf, (const uint8_t *)XIP_BASE + at, n);
      if (k.write(buf, n) != n) { ok = false; break; }
      watchdog_update();
    }
    ok = ok && k;
    if (k) k.close();
  }
  ok = ok && isRunning(PREV);
  if (ok) {
    File t = LittleFS.open(TRIAL, "w");
    ok = t && t.write('N') == 1;
    if (t) t.close();
  }
  ok = ok && schedule(NEW);
  if (!ok) cleanUp();
  return ok;
}

void updateBoot() {
  if (!LittleFS.begin() || !LittleFS.exists(TRIAL)) return;
  File t = LittleFS.open(TRIAL, "r");
  int state = t ? t.read() : -1;
  if (t) t.close();
  if (state == 'N' && isRunning(NEW)) {
    // first start of the new version: from here on, any restart brings the old one back
    t = LittleFS.open(TRIAL, "w");
    bool ok = t && t.write('A') == 1;
    if (t) t.close();
    if (ok && schedule(PREV)) { trial = true; return; }
    LittleFS.remove(COMMAND);
    return;
  }
  rolledBack = true;              // the copy did not happen, or the trial ended in a restart
  cleanUp();
}

void updateAppSeen() { appSeen = true; }
bool updateRolledBack() { return rolledBack; }
bool updateOnTrial() { return trial; }

void updateTick(bool healthy) {
  if (!trial) return;
  uint32_t t = millis();
  if (healthy && appSeen && t > 15000) {
    trial = false;
    cleanUp();
  } else if (t > 180000) {
    healthReboot(false);          // nobody could reach it for three minutes: go back
  }
}
