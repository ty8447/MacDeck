#pragma once
#include "Config.h"

// Action blob: type, then data (see PROTOCOL.md).
enum ActionType : uint8_t { ACT_NONE = 0, ACT_KEYS = 1, ACT_MEDIA = 2, ACT_TEXT = 3 };
enum ActionPhase : uint8_t { PHASE_RELEASE = 0, PHASE_PRESS = 1, PHASE_TAP = 2 };

void actionsBegin();
void actionRun(const uint8_t *action, size_t len, ActionPhase phase);
