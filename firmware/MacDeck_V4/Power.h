#pragma once
#include "Config.h"

// The I2C bus (SDA 8, SCL 9), the PCA9536 next to the charger (whether a cable powers the deck, whether the battery
// charges, and the screen's DISP wire) and the MAX17048 battery gauge. The POWER button needs no firmware: its chip
// switches the battery on and off by itself.
void powerBegin();
void powerScreen(bool on);
bool powerOnCable();       // USB power is there
bool powerCharging();
int powerBattery();        // percent, or -1 without a battery
bool powerHasGauge();      // the battery block is fitted
void powerStatus(bool on); // the status light, on the fourth pin of the PCA9536
