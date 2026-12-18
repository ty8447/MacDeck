#pragma once
#include "Config.h"

// Action blob: type, then data (see PROTOCOL.md).
enum ActionType : uint8_t { ACT_NONE = 0, ACT_KEYS = 1, ACT_MEDIA = 2, ACT_TEXT = 3, ACT_MIDI = 4, ACT_PAGE = 5, ACT_TIMER = 6, ACT_DIAL_NEXT = 7, ACT_UNLOCK = 8, ACT_GUARD = 9 };
// ACT_UNLOCK: while held, keys whose action is ACT_GUARD and then their own action work. Until then they look dimmed
// ACT_TIMER: 0 timer, 1 stopwatch, then seconds u32. ACT_DIAL_NEXT: dial, how many functions, their names with a 0 after each   // ACT_PAGE: 0 and a page to go to, or 1 for the page before and where to go without one
enum ActionPhase : uint8_t { PHASE_RELEASE = 0, PHASE_PRESS = 1, PHASE_TAP = 2 };

void actionsBegin();
void actionsReleaseAll();
extern volatile bool usbHost;   // a computer has set up the USB side: shortcuts go there, otherwise over Bluetooth
bool midiRead(uint8_t m[3]);   // a note or control that a program sent to the deck
void actionRun(const uint8_t *action, size_t len, ActionPhase phase);
