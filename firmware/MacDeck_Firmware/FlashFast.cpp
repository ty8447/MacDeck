#include "FlashFast.h"
#include <hardware/flash.h>
#include <hardware/structs/ssi.h>
#include <hardware/structs/pads_qspi.h>
#include <hardware/regs/addressmap.h>
#include <pico/bootrom.h>

static bool enabled = false;
static uint8_t sr2 = 0, divider = 0;
static uint32_t slowBoot2[64];
typedef void (*RomFn)(void);
static RomFn romConnect, romExit, romFlush;

static const uint32_t TEST_WORDS = 1024;

static uint32_t __no_inline_not_in_flash_func(sum)() {
  const volatile uint32_t *p = (const volatile uint32_t *)(XIP_NOCACHE_NOALLOC_BASE + 0x1000);
  uint32_t s = 0;
  for (uint32_t i = 0; i < TEST_WORDS; i++) s = (s << 5 | s >> 27) ^ p[i];
  return s;
}

static bool __no_inline_not_in_flash_func(waitIdle)() {
  for (uint32_t i = 0; i < 100000; i++)
    if ((ssi_hw->sr & (SSI_SR_TFE_BITS | SSI_SR_BUSY_BITS)) == SSI_SR_TFE_BITS) return true;
  return false;
}

static void __no_inline_not_in_flash_func(slow)() {
  romConnect();
  romExit();
  romFlush();
  ((RomFn)((uintptr_t)slowBoot2 + 1))();
}

// Same register values as the Pico SDK's boot2_at25sf128a.S (command EBh, continuous read), without its
// step that rewrites the chip's status register. Nothing here may touch flash, so all of it runs from RAM
// with interrupts off and the other core parked. Returns false, back in slow mode, if the bytes differ.
static bool __no_inline_not_in_flash_func(fast)(uint32_t div, uint32_t want, bool check) {
  romConnect();
  romExit();
  romFlush();
  pads_qspi_hw->io[0] = 0x21;                       // clock: 8 mA, fast edges
  uint32_t pad = pads_qspi_hw->io[1] & ~2u;         // data lines: no schmitt trigger
  for (int i = 1; i <= 4; i++) pads_qspi_hw->io[i] = pad;
  ssi_hw->ssienr = 0;
  ssi_hw->baudr = div;
  ssi_hw->rx_sample_dly = 1;
  ssi_hw->ctrlr0 = 0x005F0300;
  ssi_hw->ctrlr1 = 0;
  ssi_hw->spi_ctrlr0 = 0x00002221;
  ssi_hw->ssienr = 1;
  ssi_hw->dr0 = 0xEB;
  ssi_hw->dr0 = 0x20;
  bool ok = waitIdle();
  ssi_hw->ssienr = 0;
  ssi_hw->spi_ctrlr0 = 0x20002022;
  ssi_hw->ssienr = 1;
  if (ok && check)
    for (int i = 0; i < 4 && ok; i++) ok = sum() == want;
  if (!ok) slow();
  return ok;
}

static bool guarded(uint32_t div, uint32_t want, bool check) {
  rp2040.idleOtherCore();
  noInterrupts();
  bool ok = fast(div, want, check);
  interrupts();
  rp2040.resumeOtherCore();
  return ok;
}

void flashFastBegin() {
  romConnect = (RomFn)rom_func_lookup(ROM_FUNC_CONNECT_INTERNAL_FLASH);
  romExit = (RomFn)rom_func_lookup(ROM_FUNC_FLASH_EXIT_XIP);
  romFlush = (RomFn)rom_func_lookup(ROM_FUNC_FLASH_FLUSH_CACHE);
  for (int i = 0; i < 64; i++) slowBoot2[i] = ((const volatile uint32_t *)XIP_BASE)[i];

  uint8_t tx[2] = {0x35, 0}, rx[2] = {0, 0};        // read status register 2
  rp2040.idleOtherCore();
  noInterrupts();
  flash_do_cmd(tx, rx, 2);
  interrupts();
  rp2040.resumeOtherCore();
  sr2 = rx[1];
  if (!(sr2 & 2)) return;                           // four-line reads are not switched on in this chip

  uint32_t want = sum();
  for (uint32_t d = 2; d <= 4; d += 2) {
    if (guarded(d, want, true)) { divider = d; enabled = true; return; }
  }
}

void flashFastKeep() {
  if (!enabled || (ssi_hw->ctrlr0 & SSI_CTRLR0_SPI_FRF_BITS) == 2u << SSI_CTRLR0_SPI_FRF_LSB) return;
  guarded(divider, 0, false);
}

uint32_t flashFastInfo() { return sr2 | (uint32_t)enabled << 8 | (uint32_t)divider << 16; }
