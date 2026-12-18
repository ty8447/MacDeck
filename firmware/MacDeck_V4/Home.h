#pragma once
#include <Arduino.h>

// Home Assistant, over Wi-Fi and without a computer: the deck talks MQTT to the broker that Home Assistant uses (its
// Mosquitto add-on, for one). Every key and dial shows up in Home Assistant by itself (MQTT discovery) as an event,
// which automations can use. Bluetooth stays free to be the keyboard of a computer at the same time.
void homeBegin();
bool homeSetup(const uint8_t *p, uint32_t len);   // HOME_SETUP, over USB only
void homePoll(bool online);                        // online: Wi-Fi is joined
void homeInput(uint8_t kind, uint8_t index, int value);   // a key or dial, as InputEvent has it
void homeBattery(int percent);
void homeRoom();                                   // the sensors, once a minute
const char *homeState();                           // "off", "connecting" or "connected"
