#include "Input.h"
#include <pico/util/queue.h>

// one longer than needed, so a deck without dials compiles too
static const uint8_t PIN_ENC[DIALS + 1][2] = {BOARD_DIAL_PINS};
#ifdef BOARD_PUSH_PINS
static const uint8_t PIN_DIAL_SW[DIALS + 1] = {BOARD_PUSH_PINS};
#else
static const uint8_t PIN_DIAL_SW[DIALS + 1] = {};
static_assert(!DIALS_PUSH, "Board.h: BOARD_PUSH_PINS is missing");
#endif

volatile uint8_t inputDialInvert = 0;
volatile bool inputDialButtons = false;

static queue_t events;
static struct QueueInit {
  QueueInit() { queue_init(&events, sizeof(InputEvent), 64); }
} queueInit;  // global constructor: ready before either core starts

static void push(uint8_t kind, uint8_t index, int8_t value) {
  InputEvent e{kind, index, value};
  queue_try_add(&events, &e);  // if core 0 is badly behind, drop rather than stall the scan
}

bool inputPop(InputEvent &e) { return queue_try_remove(&events, &e); }

// ---- keys: rows are driven low one at a time (diodes point into the row), columns read with pull-ups ----
static uint8_t keyCount[KEYS];   // debounce integrator 0..4
static bool keyDown[KEYS];
static uint32_t lastScan;

static void scanKeys() {
  for (int r = 0; r < ROWS; r++) {
    pinMode(PIN_ROWS[r], OUTPUT);
    digitalWrite(PIN_ROWS[r], LOW);
    delayMicroseconds(5);
    for (int c = 0; c < COLS; c++) {
      int k = r * COLS + c;
      bool pressed = !digitalRead(PIN_COLS[c]);
      if (pressed && keyCount[k] < 4) keyCount[k]++;
      if (!pressed && keyCount[k] > 0) keyCount[k]--;
      if (!keyDown[k] && keyCount[k] == 4) { keyDown[k] = true; push(0, k, 1); }
      if (keyDown[k] && keyCount[k] == 0) { keyDown[k] = false; push(0, k, 0); }
    }
    pinMode(PIN_ROWS[r], INPUT);  // released, not driven high: two keys held never short two rows
    delayMicroseconds(5);
  }
}

static uint8_t pushCount[DIALS + 1];
static bool pushDown[DIALS + 1];

static void scanPushes() {
  if (!DIALS_PUSH) return;   // these pins may be something else
  for (int d = 0; d < DIALS; d++) {
    bool pressed = inputDialButtons && !digitalRead(PIN_DIAL_SW[d]);
    if (pressed && pushCount[d] < 8) pushCount[d]++;
    if (!pressed && pushCount[d] > 0) pushCount[d]--;
    if (!pushDown[d] && pushCount[d] == 8) { pushDown[d] = true; push(2, d, 1); }
    if (pushDown[d] && pushCount[d] == 0) { pushDown[d] = false; push(2, d, 0); }
  }
}

// ---- dials: full quadrature decode, one event per detent (both pins high on this encoder) ----
static uint8_t dialState[DIALS + 1];
static int8_t dialAcc[DIALS + 1];
static const int8_t QUAD[16] = {0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0};

static void pollDials() {
  for (int d = 0; d < DIALS; d++) {
    uint8_t s = digitalRead(PIN_ENC[d][0]) << 1 | digitalRead(PIN_ENC[d][1]);
    if (s == dialState[d]) continue;
    dialAcc[d] += QUAD[dialState[d] << 2 | s];
    dialState[d] = s;
    if (s == 3 && dialAcc[d] != 0) {          // back at rest: count the click if it really moved
      if (dialAcc[d] >= 2 || dialAcc[d] <= -2) {
        int8_t dir = dialAcc[d] > 0 ? 1 : -1;
        if (inputDialInvert & (1 << d)) dir = -dir;
        push(1, d, dir);
      }
      dialAcc[d] = 0;
    }
  }
}

void inputSetup() {
  for (uint8_t c : PIN_COLS) pinMode(c, INPUT_PULLUP);
  for (uint8_t r : PIN_ROWS) pinMode(r, INPUT);
  for (int d = 0; d < DIALS; d++) {
    pinMode(PIN_ENC[d][0], INPUT_PULLUP);
    pinMode(PIN_ENC[d][1], INPUT_PULLUP);
    if (DIALS_PUSH) pinMode(PIN_DIAL_SW[d], INPUT_PULLUP);
  }
  delay(2);
  for (int d = 0; d < DIALS; d++) dialState[d] = digitalRead(PIN_ENC[d][0]) << 1 | digitalRead(PIN_ENC[d][1]);
}

void inputLoop() {
  pollDials();                      // every pass, ~tens of kHz: no missed steps even spun fast
  uint32_t now = micros();
  if (now - lastScan >= 1000) {     // keys every 1 ms, 4 ms debounce
    lastScan = now;
    scanKeys();
    scanPushes();
  }
}
