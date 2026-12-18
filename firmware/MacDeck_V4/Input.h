#pragma once
#include "Config.h"

// Keys and dials sit on TCA9555 chips on the button board. When anything changes they pull KEY_INT low, and a task of
// its own reads them at once, so a press never waits for the screen or the radio.
void inputBegin();
bool inputPop(InputEvent &e);
extern volatile uint8_t inputDialInvert;  // bit per dial
extern volatile bool inputDialButtons;    // the dials have push switches fitted
