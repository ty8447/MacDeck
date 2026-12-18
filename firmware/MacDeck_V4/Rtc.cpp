#include "Rtc.h"
#include <Wire.h>

static const uint8_t ADDR = 0x52;
enum : uint8_t { R_STATUS = 0x0E, R_CONTROL1 = 0x0F, R_UNIX = 0x1B, R_EECMD = 0x27, R_EE_CLKOUT = 0x35, R_EE_BACKUP = 0x37 };
static bool found;

static bool get(uint8_t reg, uint8_t *dst, uint8_t n) {
  Wire.beginTransmission(ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ADDR, n) != n) return false;
  for (uint8_t i = 0; i < n; i++) dst[i] = Wire.read();
  return true;
}
static bool put(uint8_t reg, const uint8_t *src, uint8_t n) {
  Wire.beginTransmission(ADDR);
  Wire.write(reg);
  Wire.write(src, n);
  return Wire.endTransmission() == 0;
}
static uint8_t get1(uint8_t reg) { uint8_t v = 0; get(reg, &v, 1); return v; }
static void put1(uint8_t reg, uint8_t v) { put(reg, &v, 1); }

// The chip starts with the settings in its own EEPROM. Wanted there: go over to the battery when 3.3 V goes away
// (level switching), no charging of the battery (the charger does that), and no 32 kHz on CLKOUT, which costs current.
static void settle() {
  uint8_t clk = get1(R_EE_CLKOUT), bak = get1(R_EE_BACKUP);
  uint8_t wantClk = (clk & 0x78) | 0x07, wantBak = (bak & 0x80) | 0x1C;
  if (clk == wantClk && bak == wantBak) return;
  uint8_t c1 = get1(R_CONTROL1);
  put1(R_CONTROL1, c1 | 0x08);           // EERD: no refresh from the EEPROM while it is written
  put1(R_EE_CLKOUT, wantClk);
  put1(R_EE_BACKUP, wantBak);
  put1(R_EECMD, 0x00);
  put1(R_EECMD, 0x11);                   // all of the configuration into the EEPROM
  for (int i = 0; i < 40 && (get1(R_STATUS) & 0x80); i++) delay(5);
  put1(R_CONTROL1, c1 & ~0x08);
}

bool rtcBegin() {
  Wire.beginTransmission(ADDR);
  found = Wire.endTransmission() == 0;
  if (found) settle();
  return found;
}

bool rtcFound() { return found; }

bool rtcRead(uint32_t &unix) {
  if (!found) return false;
  if (get1(R_STATUS) & 0x01) return false;   // PORF: it lost all power since the time was set
  uint8_t a[4], b[4];
  for (int i = 0; i < 3; i++) {             // the counter can step between two bytes: read it until two reads agree
    if (!get(R_UNIX, a, 4) || !get(R_UNIX, b, 4)) return false;
    if (!memcmp(a, b, 4)) { unix = a[0] | a[1] << 8 | (uint32_t)a[2] << 16 | (uint32_t)a[3] << 24; return unix > 1700000000; }
  }
  return false;
}

void rtcWrite(uint32_t unix) {
  if (!found) return;
  uint8_t v[4] = {(uint8_t)unix, (uint8_t)(unix >> 8), (uint8_t)(unix >> 16), (uint8_t)(unix >> 24)};
  put(R_UNIX, v, 4);
  put1(R_STATUS, get1(R_STATUS) & ~0x01);
}
