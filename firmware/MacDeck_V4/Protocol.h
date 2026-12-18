#pragma once
#include "Config.h"

// Framed messages over the USB serial port, the encrypted Wi-Fi link (Net.h) or Bluetooth (Ble.h). See PROTOCOL.md.
enum MsgType : uint8_t {
  MSG_HELLO = 0x01, MSG_IMAGE = 0x02, MSG_IMAGE_REGION = 0x03, MSG_FILL_RECT = 0x04, MSG_FILL = 0x05,
  MSG_BRIGHTNESS = 0x06, MSG_SET_ACTION = 0x07, MSG_SET_MODE = 0x08, MSG_RUN_ACTION = 0x09,
  MSG_CLEAR = 0x0A, MSG_SETTINGS = 0x0B, MSG_REBOOT = 0x0C,
  MSG_SAVE_ICON = 0x0D, MSG_SHOW_PAGE = 0x0E, MSG_DELETE = 0x0F, MSG_ANIM_BEGIN = 0x10, MSG_ANIM_FRAME = 0x11,
  MSG_ANIM_PLAY = 0x12, MSG_SET_META = 0x13, MSG_GET_META = 0x14, MSG_SET_LAYOUT = 0x15, MSG_ANIM_STATS = 0x16, MSG_STATS = 0x83, MSG_GET_CAPS = 0x17, MSG_SET_STATES = 0x18, MSG_FLASH = 0x19, MSG_FW_BEGIN = 0x1A, MSG_FW_DATA = 0x1B, MSG_FW_END = 0x1C, MSG_NET_SETUP = 0x1D, MSG_PAGE_ACTIONS = 0x1E, MSG_SET_BOARD = 0x1F, MSG_BT_SETUP = 0x20, MSG_SET_TIME = 0x21, MSG_SET_CLOCKS = 0x22, MSG_HOME_SETUP = 0x23, MSG_CAPS = 0x84, MSG_DIAL_PRESS = 0x92, MSG_META = 0x82,
  MSG_ACK = 0x80, MSG_INFO = 0x81, MSG_KEY = 0x90, MSG_DIAL = 0x91, MSG_MIDI_IN = 0x93,
};
enum AckStatus : uint8_t { ACK_OK = 0, ACK_BAD_CRC = 1, ACK_BAD_LENGTH = 2, ACK_BAD_ARG = 3, ACK_STORAGE = 4, ACK_UNKNOWN = 5 };

// Implemented in the sketch: what each message does.
void handleMessage(uint8_t type, uint8_t seq, const uint8_t *p, uint32_t len);

bool protocolLinkOpen();                   // an app is connected, either way
bool protocolViaUsb();
bool protocolViaBluetooth();
void protocolBegin();
class USBCDC;
extern USBCDC usbSerial;
void protocolPoll();                       // read whatever has arrived, dispatch complete frames
void protocolSend(uint8_t type, uint8_t seq, const uint8_t *p, uint32_t len);
void protocolAck(uint8_t forType, uint8_t seq, uint8_t status);
