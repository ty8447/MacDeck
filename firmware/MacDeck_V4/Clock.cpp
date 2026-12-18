#include "Clock.h"
#include "Rtc.h"
#include <LittleFS.h>
#include <sys/time.h>
#include <esp_sntp.h>

// offset of the local time in minutes, and from when on the next one holds
struct Zone { uint8_t version = 1; int16_t now = 0, next = 0; uint32_t changeAt = 0; };
static Zone zone;
static bool known, sntpOn;
static volatile bool synced;

static void setSystem(uint32_t unix) {
  timeval tv = {(time_t)unix, 0};
  settimeofday(&tv, nullptr);
  known = true;
}

static void onSync(timeval *) { synced = true; }

void clockBegin() {
  File f = LittleFS.open("/tz.bin", "r");
  Zone z;
  if (f && f.read((uint8_t *)&z, sizeof z) == sizeof z && z.version == 1) zone = z;
  if (f) f.close();
  rtcBegin();
  uint32_t t;
  if (rtcRead(t)) setSystem(t);
}

void clockPoll(bool online) {
  if (online && !sntpOn) {
    sntpOn = true;
    sntp_set_time_sync_notification_cb(onSync);
    configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
  }
  if (synced) {
    synced = false;
    known = true;
    rtcWrite(time(nullptr));
  }
}

bool clockKnown() { return known; }

// u32 seconds since 1970 (UTC), i16 offset in minutes now, u32 when it changes (0: never), i16 the offset after that
bool clockSet(const uint8_t *p, uint32_t len) {
  if (len < 6) return false;
  uint32_t unix = p[0] | p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
  if (unix < 1700000000) return false;
  Zone z;
  z.now = (int16_t)(p[4] | p[5] << 8);
  z.next = z.now;
  if (len >= 12) { z.changeAt = p[6] | p[7] << 8 | (uint32_t)p[8] << 16 | (uint32_t)p[9] << 24; z.next = (int16_t)(p[10] | p[11] << 8); }
  if (z.now < -900 || z.now > 900 || z.next < -900 || z.next > 900) return false;
  setSystem(unix);
  rtcWrite(unix);
  if (memcmp(&z, &zone, sizeof z)) {
    zone = z;
    File f = LittleFS.open("/tz.bin", "w");
    if (f) { f.write((const uint8_t *)&zone, sizeof zone); f.close(); }
  }
  return true;
}

bool clockLocal(struct tm &t) {
  if (!known) return false;
  time_t now = time(nullptr);
  int off = zone.changeAt && (uint32_t)now >= zone.changeAt ? zone.next : zone.now;
  now += off * 60;
  gmtime_r(&now, &t);
  return true;
}
