#include "Update.h"
#include "Health.h"
#include <esp_ota_ops.h>

static const esp_partition_t *target;
static esp_ota_handle_t handle;
static uint32_t wantSize, wantCrc, gotSize, crc;
static bool started, trial, rolledBack, appSeen;

// The core would confirm every new firmware at once: this one waits until it has seen the app.
extern "C" bool verifyRollbackLater() { return true; }

static uint32_t crcAdd(uint32_t c, const uint8_t *p, uint32_t n) {
  while (n--) {
    c ^= *p++;
    for (int i = 0; i < 8; i++) c = c & 1 ? c >> 1 ^ 0xEDB88320 : c >> 1;
  }
  return c;
}

bool updateStart(uint32_t size, uint32_t want) {
  if (trial) return false;
  if (started) { esp_ota_abort(handle); started = false; }
  target = esp_ota_get_next_update_partition(nullptr);
  if (!target || size < 1024 || size > target->size) return false;
  if (esp_ota_begin(target, size, &handle) != ESP_OK) return false;
  started = true; wantSize = size; wantCrc = want; gotSize = 0; crc = 0xFFFFFFFF;
  return true;
}

bool updateData(uint32_t offset, const uint8_t *p, uint32_t len) {
  if (!started || offset != gotSize || offset + len > wantSize) return false;
  if (esp_ota_write(handle, p, len) != ESP_OK) return false;
  crc = crcAdd(crc, p, len);
  gotSize += len;
  return true;
}

bool updateFinish() {
  if (!started) return false;
  started = false;
  if (gotSize != wantSize || ~crc != wantCrc) { esp_ota_abort(handle); return false; }
  if (esp_ota_end(handle) != ESP_OK) return false;     // checks the image and its signature
  return esp_ota_set_boot_partition(target) == ESP_OK;
}

void updateBoot() {
  esp_ota_img_states_t s;
  const esp_partition_t *run = esp_ota_get_running_partition();
  if (run && esp_ota_get_state_partition(run, &s) == ESP_OK && s == ESP_OTA_IMG_PENDING_VERIFY) trial = true;
  const esp_partition_t *bad = esp_ota_get_last_invalid_partition();
  esp_app_desc_t d;
  rolledBack = !trial && bad && esp_ota_get_partition_description(bad, &d) == ESP_OK && strcmp(d.version, esp_app_get_description()->version);
}

void updateAppSeen() { appSeen = true; }
bool updateRolledBack() { return rolledBack; }
bool updateOnTrial() { return trial; }

void updateTick(bool healthy) {
  if (!trial) return;
  uint32_t t = millis();
  if (healthy && appSeen && t > 15000) {
    trial = false;
    esp_ota_mark_app_valid_cancel_rollback();
  } else if (t > 180000) {
    esp_ota_mark_app_invalid_rollback_and_reboot();   // nobody could reach it for three minutes: go back
  }
}
