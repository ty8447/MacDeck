#include "Health.h"
#include <esp_task_wdt.h>
#include <esp_system.h>
#include "esp32-hal-tinyusb.h"

BootReport bootReport;
bool safeMode;
RTC_NOINIT_ATTR static uint32_t lastStage;    // magic << 16 | message << 8 | stage

void healthBegin() {
  esp_reset_reason_t r = esp_reset_reason();
  bool froze = r == ESP_RST_TASK_WDT || r == ESP_RST_INT_WDT || r == ESP_RST_WDT || r == ESP_RST_PANIC;
  if (froze && (lastStage >> 16) == 0x4D44) {
    bootReport = {true, (uint8_t)lastStage, (uint8_t)(lastStage >> 8)};
    safeMode = true;
  }
  lastStage = 0x4D440000 | ST_BOOT;
  esp_task_wdt_config_t c = {.timeout_ms = 8000, .idle_core_mask = 0, .trigger_panic = true};
  esp_task_wdt_reconfigure(&c);
  esp_task_wdt_add(nullptr);
}

void healthStage(uint8_t stage, uint8_t message) { lastStage = 0x4D440000 | message << 8 | stage; }
void healthFeed() { esp_task_wdt_reset(); }

void healthReboot(bool bootloader) {
  lastStage = 0;
  if (bootloader) usb_persist_restart(RESTART_BOOTLOADER);
  esp_restart();
}
