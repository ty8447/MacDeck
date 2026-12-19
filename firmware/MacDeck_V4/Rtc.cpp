#include "Rtc.h"
#include <Wire.h>

// Two kinds: the BM8563 (or PCF8563, I2C 0x51) of newer boards, and the RV-3028-C7 (0x52) of the first ones.
static const uint8_t RV = 0x52, BM = 0x51;
static uint8_t ADDR = RV;
enum : uint8_t { R_STATUS = 0x0E, R_CONTROL1 = 0x0F, R_UNIX = 0x1B, R_EECMD = 0x27, R_EE_CLKOUT = 0x35, R_EE_BACKUP = 0x37 };
static bool found, bm;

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

static bool here(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }

// ---- BM8563 / PCF8563: the time as BCD date and clock, kept in UTC
static uint8_t bcd(uint8_t v) { return (v >> 4) * 10 + (v & 0x0F); }
static uint8_t tobcd(uint8_t v) { return (v / 10) << 4 | v % 10; }
// days since 1970-01-01 and back (Howard Hinnant's civil calendar)
static int32_t daysFrom(int y, unsigned m, unsigned d) { y -= m <= 2; int32_t era = y / 400; unsigned yoe = y - era * 400, doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy; return era * 146097 + doe - 719468; }
static void civil(int32_t z, int &y, unsigned &m, unsigned &d) { z += 719468; int32_t era = z / 146097; unsigned doe = z - era * 146097, yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365, doy = doe - (365 * yoe + yoe / 4 - yoe / 100), mp = (5 * doy + 2) / 153; d = doy - (153 * mp + 2) / 5 + 1; m = mp < 10 ? mp + 3 : mp - 9; y = yoe + era * 400 + (m <= 2); }

static bool bmRead(uint32_t &unix) {
  uint8_t r[7];
  if (!get(0x02, r, 7)) return false;
  if (r[0] & 0x80) return false;                 // VL: the voltage was too low, the time is not known
  int y = 2000 + bcd(r[6]) + (r[5] & 0x80 ? 100 : 0);
  unix = (uint32_t)daysFrom(y, bcd(r[5] & 0x1F), bcd(r[3] & 0x3F)) * 86400 + bcd(r[2] & 0x3F) * 3600 + bcd(r[1] & 0x7F) * 60 + bcd(r[0] & 0x7F);
  return unix > 1700000000;
}
static void bmWrite(uint32_t unix) {
  int y; unsigned m, d; int32_t days = unix / 86400; uint32_t s = unix % 86400;
  civil(days, y, m, d);
  uint8_t r[7] = {tobcd(s % 60), tobcd(s / 60 % 60), tobcd(s / 3600), tobcd(d), (uint8_t)((days + 4) % 7), (uint8_t)(tobcd(m) | (y >= 2100 ? 0x80 : 0)), tobcd(y % 100)};
  put(0x02, r, 7);                               // writing the seconds also clears VL
}

bool rtcBegin() {
  bm = here(BM);
  found = bm || here(RV);
  ADDR = bm ? BM : RV;
  if (!found) return false;
  if (bm) { put1(0x00, 0x00); put1(0x01, 0x00); put1(0x0D, 0x00); }   // running, no alarms, no 32 kHz on CLKOUT
  else settle();
  return true;
}

bool rtcFound() { return found; }

bool rtcRead(uint32_t &unix) {
  if (!found) return false;
  if (bm) return bmRead(unix);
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
  if (bm) return bmWrite(unix);
  uint8_t v[4] = {(uint8_t)unix, (uint8_t)(unix >> 8), (uint8_t)(unix >> 16), (uint8_t)(unix >> 24)};
  put(R_UNIX, v, 4);
  put1(R_STATUS, get1(R_STATUS) & ~0x01);
}
