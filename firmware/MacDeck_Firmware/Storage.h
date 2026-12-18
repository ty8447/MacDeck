#pragma once
#include "Config.h"

// Everything lives in the Nano's own flash (LittleFS), not on the SD card: that shares the display's
// SPI bus, while the flash has its own.
//   /p/PP/kNN.565  key NN's icon on page PP: w u16, h u16, RGB565 big-endian pixels
//   /p/PP/aNN.anm  key NN's animation: frame records (see Anim.cpp)
//   /p/PP/lNN.565 and bNN.anm  the same for the key's second look
//   /actions.bin   standalone actions of firmware before 0.10, for the home page   /a/PP.bin  those of page PP   /settings.bin   /meta.bin  the app's sync manifest
struct Settings {
  uint8_t version = 1;
  uint8_t brightness = 255;
  uint8_t dialInvert = 0;
  uint8_t dialButtons = 0;
  uint8_t highlight = 1;     // a frame around a key while it is held
};

const int PAGES = 64;
// Each key can have a second look, shown while it is "on" (muted, recording ...): alt = true.
const char *keyPath(int page, int key, bool anim, bool alt);
bool storageHasLook(int page, int key, bool alt);

bool storageBegin();
uint32_t storageTotal();
uint32_t storageUsed();

bool storageSaveIcon(int page, int key, bool alt, uint16_t w, uint16_t h, const uint8_t *pixels);
bool storageDrawIcon(int page, int key, bool alt);   // false if none saved
void storageDeleteLook(int page, int key, bool alt);
void storageDeleteKey(int page, int key);          // both looks
void storageDeletePage(int page);
void storageDeleteAllPages();

bool storageLoadActions(uint8_t actions[SLOTS][ACTION_MAX]);
// The actions of one page, so the deck can change pages without the app. False, and all empty, if it has none.
bool storageLoadPageActions(int page, uint8_t actions[SLOTS][ACTION_MAX]);
bool storageSavePageActions(int page, const uint8_t actions[SLOTS][ACTION_MAX]);
bool storageSaveActions(const uint8_t actions[SLOTS][ACTION_MAX]);
void storageDeleteActions();

bool storageLoadSettings(Settings &s);
bool storageSaveSettings(const Settings &s);

bool storageLoadLayout(Layout &l);   // false, and l untouched, if none is saved or it is unusable
bool storageSaveLayout(const Layout &l);

bool storageSaveMeta(const uint8_t *data, uint32_t len);
uint32_t storageLoadMeta(uint8_t *dst, uint32_t max);
