#include "Power.h"
#include "Board.h"
#include <Wire.h>

static const uint8_t PCA = 0x41, GAUGE = 0x36;
static uint8_t pcaOut = 0x08;            // the status light is off when its pin is high

static bool writeReg(uint8_t chip, uint8_t reg, uint8_t v) {
  Wire.beginTransmission(chip);
  Wire.write(reg);
  Wire.write(v);
  return Wire.endTransmission() == 0;
}
static int readReg(uint8_t chip, uint8_t reg, int n) {
  Wire.beginTransmission(chip);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(chip, (uint8_t)n) != n) return -1;
  int v = 0;
  for (int i = 0; i < n; i++) v = v << 8 | Wire.read();
  return v;
}

void powerBegin() {
  Wire.begin(8, 9, 400000);
  // every pin an input but DISP
  uint8_t outs = (board.screenOn.set() ? 1 << board.screenOn.bit : 0) | 0x08;
  writeReg(PCA, 1, pcaOut);
  writeReg(PCA, 3, 0x0F & ~outs);
}

void powerScreen(bool on) {
  if (!board.screenOn.set()) return;
  uint8_t b = 1 << board.screenOn.bit;
  pcaOut = on ? pcaOut | b : pcaOut & ~b;
  writeReg(PCA, 1, pcaOut);
}

// The charger's outputs pull low when true.
static bool low(const ChipPin &p) {
  if (!p.set()) return false;
  int v = readReg(PCA, 0, 1);
  return v >= 0 && !(v >> p.bit & 1);
}
bool powerOnCable() { return low(board.usb); }
bool powerCharging() { return low(board.charging); }

void powerStatus(bool on) {
  uint8_t was = pcaOut;
  pcaOut = on ? pcaOut & ~0x08 : pcaOut | 0x08;
  if (pcaOut != was) writeReg(PCA, 1, pcaOut);
}

bool powerHasGauge() { Wire.beginTransmission(GAUGE); return Wire.endTransmission() == 0; }

int powerBattery() {
  int mv = readReg(GAUGE, 0x02, 2);          // 78.125 uV a step
  if (mv < 0 || (uint32_t)mv * 78125 / 1000000 < 2800) return -1;
  int soc = readReg(GAUGE, 0x04, 2);
  return soc < 0 ? -1 : min(100, soc >> 8);
}
