#include "Health.h"
#include <hardware/watchdog.h>
#include <hardware/structs/watchdog.h>

BootReport bootReport;
bool safeMode = false;

static const uint32_t MAGIC = 0x4D440000;  // "MD" in the top half of scratch[0], stage + message below
static const uint32_t TIMEOUT_MS = 4000;    // long enough for the slowest flash write (one 160x160 icon)
static volatile uint32_t core1Beats;
static uint32_t seenBeats, beatTime;

void healthBegin() {
  uint32_t s = watchdog_hw->scratch[0];
  // watchdog_enable_caused_reboot() is true only for a real timeout, not for uploads or our own reboots.
  bootReport.froze = watchdog_enable_caused_reboot() && (s & 0xFFFF0000) == MAGIC;
  bootReport.stage = s & 0xFF;
  bootReport.message = (s >> 8) & 0xFF;
  safeMode = bootReport.froze;
  healthStage(ST_BOOT);
  watchdog_enable(TIMEOUT_MS, true);   // paused while a debugger halts the chip
  beatTime = millis();
}

void healthStage(uint8_t stage, uint8_t message) {
  watchdog_hw->scratch[0] = MAGIC | message << 8 | stage;
}

void healthCore1Beat() { core1Beats = core1Beats + 1; }

void healthFeed() {
  uint32_t b = core1Beats;
  if (b != seenBeats) { seenBeats = b; beatTime = millis(); }
  if (millis() - beatTime < 1500) watchdog_update();
  else healthStage(ST_CORE1);           // core 1 is stuck: let the watchdog fire and say why
}

void healthReboot(bool bootloader) {
  watchdog_hw->scratch[0] = 0;
  delay(50);                            // let the ACK leave over USB
  if (bootloader) rp2040.rebootToBootloader();
  else rp2040.reboot();
}
