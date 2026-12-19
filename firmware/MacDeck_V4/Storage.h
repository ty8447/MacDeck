#pragma once
#include "Config.h"
#include <FS.h>

// Pictures and animations live on the soldered SD storage (SD_MMC, four data wires):
//   /p/PP/kNN.565  key NN's picture on page PP: w u16, h u16, RGB565 big-endian pixels
//   /p/PP/aNN.anm  key NN's animation (see Anim.h);  lNN.565 and bNN.anm  the same for the key's second look
//   /meta.bin  the app's list of what is stored here
// Small files live in the controller's own flash (LittleFS): /board.json, /a/PP.bin (actions of page PP),
// /settings.bin, /net.bin.
struct Settings {
  uint8_t version = 1;
  uint8_t brightness = 255;
  uint8_t dialInvert = 0;
  uint8_t dialButtons = 1;
  uint8_t highlight = 1;
  uint8_t bluetooth = 1;     // the deck shows itself as a Bluetooth keyboard
  uint8_t buzz = 1;          // key buzz: 0 off, 1 light, 2 strong
  uint8_t autoLight = 1;     // brightness follows the room
  uint8_t dimAfter = 2;      // minutes without a key or a hand, then dim. 0: never
};

typedef uint8_t ActionTable[MAX_SLOTS][ACTION_MAX];

extern fs::FS *pictureFs;      // the SD storage, or the controller's own flash when there is none
#define pictures (*pictureFs)
bool storageOnChip();          // pictures are on the SD card or the storage chip
const char *keyPath(int page, int key, bool anim, bool alt);
bool storageHasLook(int page, int key, bool alt);

bool storageBegin();            // the SD storage. The flash is started earlier, by smallBegin()
bool smallBegin();
uint64_t storageTotal();
uint64_t storageUsed();

bool storageSaveIcon(int page, int key, bool alt, uint16_t w, uint16_t h, const uint8_t *pixels);
bool storageDrawIcon(int page, int key, bool alt);
void storageDeleteLook(int page, int key, bool alt);
void storageDeleteKey(int page, int key);
void storageDeletePage(int page);
void storageDeleteAllPages();
void storagePageDir(int page);

bool storageLoadPageActions(int page, ActionTable &actions);
bool storageSavePageActions(int page, const ActionTable &actions);
void storageDeleteActions();

bool storageLoadSettings(Settings &s);
bool storageSaveSettings(const Settings &s);
bool storageSaveMeta(const uint8_t *data, uint32_t len);
uint32_t storageLoadMeta(uint8_t *dst, uint32_t max);
