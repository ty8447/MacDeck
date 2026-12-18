#pragma once
#include <Arduino.h>

// The time on the deck alone: from the clock chip at power-on, from the app when it connects, and from the internet
// while Wi-Fi is on. The app also gives the offset of the local time, and when it changes next (summer time).
void clockBegin();
void clockPoll(bool online);          // online: Wi-Fi is joined
bool clockKnown();
bool clockSet(const uint8_t *p, uint32_t len);   // SET_TIME
bool clockLocal(struct tm &t);         // false while the time is not known
