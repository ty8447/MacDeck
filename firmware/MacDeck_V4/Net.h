#pragma once
#include "Config.h"

// Wi-Fi link to the app, through the ESP32-S3s own radio. Off until the app sets it up over USB, which is
// also how both sides get their shared 32-byte key. Everything after the handshake is encrypted and
// authenticated (ChaCha20-Poly1305). USB always wins: while an app has the USB port open, no Wi-Fi client
// is let in. See PROTOCOL.md, "Wi-Fi".
void netBegin();
bool netSetup(const uint8_t *p, uint32_t len);   // NET_SETUP payload: switches it on or off, and saves it
void netPoll(bool usbOpen);
bool netJoined();                               // on the Wi-Fi network
bool netOpen();                                  // an app is connected and has proved that it knows the key
uint32_t netRead(uint8_t *dst, uint32_t want);   // 0 if nothing is waiting
void netWrite(const uint8_t *p, uint32_t len);
void netFlush();
const char *netState();                          // "off", "joining" or "joined"
const char *netAddress();                        // "" or the IP address
const char *deckId();                            // the serial number the app knows the deck by
