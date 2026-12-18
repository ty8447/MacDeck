#include "Input.h"
#include "Board.h"
#include <Wire.h>

volatile uint8_t inputDialInvert = 0;
volatile bool inputDialButtons = true;
static QueueHandle_t queue;
static SemaphoreHandle_t changed;
static const uint32_t DEBOUNCE_MS = 5;

static uint16_t pins[MAX_CHIPS];      // 1 where a pin is pulled low (pressed)

static bool readChips() {
  bool ok = true;
  for (int c = 0; c < board.chips; c++) {
    Wire.beginTransmission(board.chip[c]);
    Wire.write(0);                    // input port 0, then 1
    if (Wire.endTransmission(false) != 0 || Wire.requestFrom(board.chip[c], (uint8_t)2) != 2) { ok = false; continue; }
    uint16_t v = Wire.read();
    v |= Wire.read() << 8;
    pins[c] = ~v;
  }
  return ok;
}

static bool low(const ChipPin &p) {
  for (int c = 0; c < board.chips; c++) if (board.chip[c] == p.chip) return pins[c] >> p.bit & 1;
  return false;
}

static void send(uint8_t kind, uint8_t index, int8_t value) {
  InputEvent e{kind, index, value};
  xQueueSend(queue, &e, 0);
}

struct Debounced { bool state, seen; uint32_t since; };
static Debounced keys[MAX_KEYS], pushes[MAX_DIALS];
static uint8_t quad[MAX_DIALS];
static int8_t steps[MAX_DIALS];

static void debounce(Debounced &d, bool now, uint32_t t, uint8_t kind, uint8_t index) {
  if (now != d.seen) { d.seen = now; d.since = t; }
  else if (now != d.state && t - d.since >= DEBOUNCE_MS) { d.state = now; send(kind, index, now); }
}

static void IRAM_ATTR onChange() {
  BaseType_t woke = pdFALSE;
  xSemaphoreGiveFromISR(changed, &woke);
  if (woke) portYIELD_FROM_ISR();
}

static void task(void *) {
  // one step of the quadrature: -1, 0 or +1 for each old and new pair of A and B
  static const int8_t TABLE[16] = {0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0};
  bool settling = false;
  while (true) {
    // a change wakes it at once; while a key is settling it looks again soon
    xSemaphoreTake(changed, pdMS_TO_TICKS(settling ? 2 : 50));
    if (!readChips()) continue;
    uint32_t t = millis();
    settling = false;
    for (int k = 0; k < KEYS; k++) {
      debounce(keys[k], low(board.key[k]), t, 0, k);
      settling |= keys[k].seen != keys[k].state;
    }
    for (int d = 0; d < DIALS; d++) {
      uint8_t ab = low(board.dialA[d]) << 1 | low(board.dialB[d]);
      int8_t s = TABLE[quad[d] << 2 | ab];
      quad[d] = ab;
      if (inputDialInvert >> d & 1) s = -s;
      steps[d] += s;
      if (steps[d] >= 4 || steps[d] <= -4) {        // one click of the dial is four steps
        send(1, d, steps[d] > 0 ? 1 : -1);
        steps[d] = 0;
      }
      if (inputDialButtons && board.dialPush[d].set()) {
        debounce(pushes[d], low(board.dialPush[d]), t, 2, d);
        settling |= pushes[d].seen != pushes[d].state;
      }
    }
  }
}

void inputBegin() {
  queue = xQueueCreate(64, sizeof(InputEvent));
  changed = xSemaphoreCreateBinary();
  if (!board.ok) return;
  pinMode(board.keysChanged, INPUT_PULLUP);
  readChips();
  for (int d = 0; d < DIALS; d++) quad[d] = low(board.dialA[d]) << 1 | low(board.dialB[d]);
  attachInterrupt(board.keysChanged, onChange, FALLING);
  xTaskCreatePinnedToCore(task, "input", 4096, nullptr, configMAX_PRIORITIES - 2, nullptr, 1);
}

bool inputPop(InputEvent &e) { return queue && xQueueReceive(queue, &e, 0) == pdTRUE; }
