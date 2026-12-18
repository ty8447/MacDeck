#pragma once
#include "Config.h"

// Bluetooth Low Energy, the only kind the ESP32-S3 has. The deck is a wireless keyboard (HID over GATT), so its
// shortcuts work on a computer, tablet or phone without the app. It also offers a service for the app with the same
// framed messages as USB (PROTOCOL.md, "Bluetooth"), which the app uses for everything but storing pictures.
// Bluetooth pairs and encrypts the link. On top of that the app's service runs the same encrypted session as Wi-Fi
// (Session.h), with a key that the app gave the deck over USB: pairing alone does not let anyone use it.
void bleBegin(bool keyboard);
bool bleKeyboardReady();                     // a paired host listens to the keyboard
void bleSendKeys(uint8_t mods, const uint8_t keys[6]);
void bleSendConsumer(uint16_t usage);
void bleBattery(int percent);

bool bleOpen();                              // the app has the service open
uint32_t bleRead(uint8_t *dst, uint32_t want);
void bleWrite(const uint8_t *p, uint32_t len);
void bleFlush();
void bleDrop();                              // the cable took over
void blePoll();                              // from loop(): the handshake, and a link that went quiet
bool bleSetup(const uint8_t *key, uint32_t len);   // BT_SETUP, over USB
