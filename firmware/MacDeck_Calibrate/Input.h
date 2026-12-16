#pragma once
#include "Config.h"

// Runs on core 1: scans the key matrix and decodes both dials, nothing else.
void inputSetup();
void inputLoop();
bool inputPop(InputEvent &e);   // core 0 side
extern volatile uint8_t inputDialInvert;  // bit per dial
