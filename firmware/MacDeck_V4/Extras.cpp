#include "Extras.h"
#include "Display.h"
#include "Power.h"
#include <Wire.h>

static const uint8_t APDS = 0x39, SHT = 0x44, DRV = 0x5A;
static bool sensor, climate, buzzer;
static uint8_t buzz = 1, dimAfter = 2, base = 255, shown = 0;
static bool autoLight = true, hand;
static float tempC = NAN, humid = NAN;
static int lux = -1;
static uint32_t lastActive, climateAt, lightAt, blinkAt;
static bool climateWaiting;
static float level = 1;                   // what the room asks for, 0.1 to 1

static bool put(uint8_t chip, uint8_t reg, uint8_t v) {
  Wire.beginTransmission(chip); Wire.write(reg); Wire.write(v);
  return Wire.endTransmission() == 0;
}
static int get(uint8_t chip, uint8_t reg) {
  Wire.beginTransmission(chip); Wire.write(reg);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(chip, (uint8_t)1) != 1) return -1;
  return Wire.read();
}
static bool there(uint8_t chip) { Wire.beginTransmission(chip); return Wire.endTransmission() == 0; }

static void apply() {
  uint8_t want = base;
  if (sensor && autoLight) want = max(8, (int)(base * level));
  if (sensor && dimAfter && millis() - lastActive > dimAfter * 60000UL && !hand) want = min(want, (uint8_t)max(4, base / 10));
  if (want != shown) { shown = want; displayBrightness(want); }
}

void extrasBegin() {
  lastActive = millis();
  int id = get(APDS, 0x92);
  sensor = id == 0xAB || id == 0x9C || id == 0xA8;
  if (sensor) {
    put(APDS, 0x80, 0x00);
    put(APDS, 0x81, 0xDB);                // light: 37 cycles, 103 ms
    put(APDS, 0x8E, 0x87);                // hand: 16 us pulses, 8 of them
    put(APDS, 0x8F, 0x05);                // 100 mA light, 4x for the hand, 4x for light
    put(APDS, 0x80, 0x07);                // on, light and hand
  }
  climate = there(SHT);
  buzzer = there(DRV);
  if (buzzer) {
    put(DRV, 0x01, 0x00);                 // out of standby, started from here
    put(DRV, 0x03, 0x01);                 // the effects for coin motors
  }
}

void extrasSettings(uint8_t b, bool a, uint8_t d) { buzz = min(b, (uint8_t)2); autoLight = a; dimAfter = d; apply(); }
void extrasBrightness(uint8_t l) { base = l; shown = 0; apply(); }

void extrasPressed() {
  lastActive = millis();
  apply();
  if (buzzer && buzz) {
    put(DRV, 0x04, buzz == 2 ? 1 : 10);   // strong click, or a short double click at half strength
    put(DRV, 0x05, 0);
    put(DRV, 0x0C, 1);
  }
}

static void status(bool on) { powerStatus(on); }

void extrasPoll(bool linked, bool charging) {
  uint32_t now = millis();
  // connected: on. Charging without a connection: a slow blink
  if (charging && !linked) { if (now - blinkAt > 1000) blinkAt = now; status(now - blinkAt < 150); }
  else status(linked);
  if (sensor && now - lightAt > 250) {
    lightAt = now;
    int lo = get(APDS, 0x94), hi = get(APDS, 0x95), p = get(APDS, 0x9C);
    if (lo >= 0 && hi >= 0) {
      int c = hi << 8 | lo;
      lux = c / 4;                        // rough: the gain and time above give about 4 counts a lux
      float want = constrain(log10f(1 + c) / 4.0f, 0.1f, 1.0f);   // dark room to daylight
      level += (want - level) * 0.1f;     // slowly, so a shadow does not flicker
    }
    bool near = p > 40;
    if (near && !hand) lastActive = now;
    hand = near;
    apply();
  }
  if (climate) {
    if (!climateWaiting && now - climateAt > 30000) {
      Wire.beginTransmission(SHT); Wire.write(0xFD); climateWaiting = Wire.endTransmission() == 0; climateAt = now;
    } else if (climateWaiting && now - climateAt > 12) {
      climateWaiting = false;
      uint8_t b[6];
      if (Wire.requestFrom(SHT, (uint8_t)6) == 6) {
        for (auto &x : b) x = Wire.read();
        tempC = -45 + 175.0f * (b[0] << 8 | b[1]) / 65535;
        humid = constrain(-6 + 125.0f * (b[3] << 8 | b[4]) / 65535, 0.0f, 100.0f);
      }
    }
  }
}

bool extrasHasSensor() { return sensor; }
bool extrasHasClimate() { return climate; }
bool extrasHasBuzz() { return buzzer; }
bool extrasClimate(float &c, float &h) { if (isnan(tempC)) return false; c = tempC; h = humid; return true; }
int extrasLux() { return sensor ? lux : -1; }
bool extrasHand() { return hand; }
