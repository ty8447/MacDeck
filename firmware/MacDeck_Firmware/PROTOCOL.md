# Mac Deck USB protocol, version 1

The deck shows up as one USB device with two parts:

- **A USB keyboard and media-key device.** It types keys and sends volume and media keys. Windows and macOS need no driver.
- **A USB serial port.** The desktop app talks to the deck here. The baud rate is ignored. USB ID `2341:005F` (`2341:005E` on firmware without the keyboard).

## Key size

`INFO` gives the size of one key in pixels (100×100 on this board: the keys are lined up with the PCB cutouts, not edge to edge). Send pictures at that size. Larger ones are refused, smaller ones are centerd. The deck keeps the layout in `/layout.bin`, set by `MacDeck_Calibrate` or `SET_LAYOUT`.

## Pages

The deck stores up to 64 pages of icons and animations in its own flash and draws them itself, so switching pages costs one short message. Page 0 is **home**: it is shown at power-on.

From firmware 0.10 (`page_actions` in CAPS) every page has its own standalone actions, sent with `PAGE_ACTIONS`, and a key with a page action changes the page on the deck itself. So pages and profiles work without the app, on a cable or a power supply. When the app disconnects, the deck stays on its page if that page has actions, and goes home otherwise. Older firmware keeps only the actions of the home page, sent with `SET_ACTION`.

From firmware 0.11 (`dial_modes` in CAPS, 4) the slots after the dial pushes hold the other functions of each dial: for dial d and function m (1 to 3), slot `SLOT_DIAL_PRESS0 + DIALS + (d × 3 + m − 1) × 3` turns left, the next one turns right, and the one after pushes. Keys with live values get a stored picture too, which shows what they can without the app: the time a timer starts from, and a dash for a value only the computer knows.

Keys and dials come first: the deck handles them between the pictures of a page and between the frames of animations, so a press never waits until a whole page is drawn. A page key pressed while a page is drawn stops that drawing and shows the new page.

## Modes

- **Standalone** (the default): the deck runs the actions stored on it, so it works with no app installed.
- **Host**: the app has sent `SET_MODE 1` and keeps the port open. The deck only reports key and dial events, and the app decides what to do. Closing the port (DTR drops) puts the deck back in standalone mode at once.

Key and dial events are sent to an open port in both modes.

## Keeping the screen fast

The display link (about 20 MHz) is the bottleneck: a full 160×160 picture costs about 20 ms, a 100×100 one about 8. The display keeps its own picture, so nothing is redrawn unless the app asks. For animation, compare each frame with the last one and send only the changed rectangle with `IMAGE_REGION`, or `FILL_RECT` for solid areas. The cost scales with the pixels sent.

## Freeze recovery

A watchdog restarts the deck if it ever locks up. The next start is in **safe mode**: the step that froze is skipped, USB keeps working, and `INFO` reports `froze = 1` with the stage (1 boot, 2 keyboard, 3 display, 4 storage, 5 loading, 6 drawing icons, 10 main loop, 11 receiving, 12 input events, 13 handling a message, 14 saving, 15 animation, 20 input core stopped). `REBOOT 0` leaves safe mode.

## Frame format (all numbers little-endian)

| Bytes | Field |
|---|---|
| 2 | magic `4D 44` ("MD") |
| 1 | type |
| 1 | seq (echoed in the ACK) |
| 4 | payload length |
| n | payload |
| 2 | CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) over type, seq, length and payload |

Every app-to-deck frame gets an `ACK` with the same `seq`. Wait for it before sending the next image; that is the flow control.

## App to deck

| Type | Name | Payload |
|---|---|---|
| 0x01 | HELLO | none. The deck replies with `INFO`, then an `ACK` |
| 0x02 | IMAGE | key u8, flags u8, w u16, h u16, then w×h pixels of RGB565 **big-endian**, row by row. Max one key (see Key size). Smaller images are centerd on a black tile |
| 0x03 | IMAGE_REGION | key u8, x u16, y u16, w u16, h u16, then w×h pixels (RGB565 big-endian). Redraws only that rectangle of the key, x and y measured from the key's top-left. Never saved. Use it for animation: send only the part of the frame that changed |
| 0x04 | FILL_RECT | key u8, x u16, y u16, w u16, h u16, color u16. The display chip fills the area itself, so no pixel data crosses the bus. Never saved |
| 0x05 | FILL | key u8, flags u8, color u16 (RGB565) |
| 0x06 | BRIGHTNESS | level u8 (0–255), flags u8 |
| 0x07 | SET_ACTION | slot u8, then an action (below). Always saved to flash |
| 0x08 | SET_MODE | 0 = standalone, 1 = host |
| 0x09 | RUN_ACTION | down u8 (1 press, 0 release, 2 tap), then an action. The deck runs it as its own keyboard, so the app needs no macOS Accessibility permission to send keys |
| 0x0A | CLEAR | what u8: bit0 = images, bit1 = actions. Clears flash and redraws the defaults |
| 0x0B | SETTINGS | encoder invert bits u8 (bit 0 dial 1, bit 1 dial 2, up to 4), then optionally dial buttons u8 (1 = the dials have push switches), then optionally highlight u8 (1 = frame around a held key, the default). A V4 also takes the Bluetooth keyboard u8 (1 = on), the key buzz u8 (0 off, 1 light, 2 strong), brightness from the room u8 and the minutes until it dims without a key or a hand u8 (0 never) |
| 0x0C | REBOOT | 0 = restart, 1 = restart into the USB bootloader (RPI-RP2 drive) for a firmware update |
| 0x0D | SAVE_ICON | page u8, key u8, w u16, h u16, pixels. Stores a key's icon on a page (0–63) in flash. Redrawn at once if that page is showing. Key + 0x80 stores its second look (also for ANIM_BEGIN and ANIM_FRAME) |
| 0x0E | SHOW_PAGE | page u8. Draws that page from flash and starts its animations: the cheap way to switch pages |
| 0x0F | DELETE | page u8 (0xFF = all), key u8 (0xFF = whole page, key + 0x80 = only its second look) |
| 0x10 | ANIM_BEGIN | page u8, key u8. Starts a new, empty animation for that key (replaces its icon) |
| 0x11 | ANIM_FRAME | page u8, key u8, delay_ms u16, x u16, y u16, w u16, h u16, pixels. Appends one frame: only the rectangle that changed since the previous frame. Frame 0 must cover the whole image. Playback loops back to frame 1 |
| 0x12 | ANIM_PLAY | none. Restarts the animations on the page being shown, e.g. after uploading one |
| 0x13 | SET_META | up to 8 KB (16 KB on decks with more than 15 keys, 32 KB with more than 32), stored as-is. The app keeps its sync manifest here (what is on the deck), so it never re-uploads unchanged icons |
| 0x18 | SET_STATES | page u8, mask u16, u32 or u64 (bit per key: u32 from firmware 0.7 on and needed above 16 keys, u64 from 0.8 on and needed above 32). Keys with their bit set show their second look. Forgotten when the app disconnects |
| 0x19 | FLASH | key u8, color u16, ms u16 (max 3000). A colored frame around the key, then it is drawn again from storage, unless the app drew it (IMAGE, FILL): then the app must send it again, as also after a key is released |
| 0x1A | FW_BEGIN | size u32, CRC-32 u32. Starts a safe update (see Update.h) |
| 0x1B | FW_DATA | offset u32, bytes. In order |
| 0x1C | FW_END | Checks the file, keeps the running firmware, restarts into the new one on trial. `ACK_BAD_ARG`: the file is damaged or its first 12 KB (boot code and copier) differ, then update with the UF2 file |
| 0x1D | NET_SETUP | 1, key (32 bytes), name length u8, Wi-Fi name, password length u8, password. A single 0 switches Wi-Fi off. Only accepted over USB |
| 0x1E | PAGE_ACTIONS | page u8, then for every slot: its length u8 (0 for none) and an action (below). Saved to flash (firmware 0.10) |
| 0x1F | SET_BOARD | V4 only: the `layout.json` that the board maker made for this board, as text. The deck checks it, keeps it and starts again with it. Only over USB |
| 0x20 | BT_SETUP | V4 only: the 32-byte key of the app's Bluetooth link. Only over USB |
| 0x21 | SET_TIME | V4 only: u32 seconds since 1970 (UTC), i16 offset of the local time in minutes, u32 when that offset changes next (0: never) and i16 the offset after it. The deck keeps it in its clock chip |
| 0x22 | SET_CLOCKS | V4 only: a page, then for each key how the deck draws the time on it when the app is not there: 0 not, 1 24 hours, 2 12 hours, 3 the date, 4 a clock face |
| 0x23 | HOME_SETUP | V4 only: 0 to switch Home Assistant off, or 1, the port u16, then the address, the user and the password of the MQTT broker, each with a 0 after it. Only over USB |
| 0x17 | GET_CAPS | none. The deck replies with `CAPS` |
| 0x16 | ANIM_STATS | none. The deck replies with `STATS` |
| 0x15 | SET_LAYOUT | x0 u16, y0 u16 (center of key 1), span x u16, span y u16 (first to last column / row, center to center), w u16, h u16 (one key). Saved, then redrawn |
| 0x14 | GET_META | none. The deck replies with `META` |

Flags for IMAGE, FILL and BRIGHTNESS: bit0 = also save to flash. Without it the change only lasts until power-off, which is the right way to stream animation frames.

### Slots

| Slot | Input |
|---|---|
| 0–14 | key 1–15. Key 1 is top-left, then left to right, top to bottom |
| 16 / 17 | dial 1 turned left / right |
| 18 / 19 | dial 2 turned left / right |
| 20 / 21 | dial 1 / 2 pushed |

That is for 5 x 3 keys and 2 dials. In general, with K keys and D dials: the keys are slots 0 to K-1, the turns begin at T = the larger of 16 and K (dial d: T + 2d left, T + 2d + 1 right), and the pushes at T + 2D.

### Action (up to 64 bytes)

| type | Meaning | Data |
|---|---|---|
| 0 | nothing | none |
| 1 | key combo | modifiers u8 (HID bits: 0 LCtrl, 1 LShift, 2 LAlt, 3 LGUI/Cmd/Win, 4 RCtrl, 5 RShift, 6 RAlt, 7 RGUI), then up to 6 HID keyboard usage codes (0x04 = A … 0x73 = F24) |
| 2 | media / consumer key | usage u16, e.g. 0xE9 volume up, 0xEA volume down, 0xE2 mute, 0xCD play/pause, 0xB5 next, 0xB6 previous |
| 3 | type text | ASCII bytes (US layout) |
| 4 | MIDI (firmware 0.9) | three bytes of a MIDI message for the press, then three for the release. A first byte of 0 sends nothing |
| 5 | Page (firmware 0.10) | 0 and the page to show, or 1 for the page shown before and the page to show when there is none (0xFF: stay). The deck remembers the last 8 pages |
| 6 | Timer (firmware 0.11) | 0 for a timer or 1 for a stopwatch, then seconds u32. The deck counts and shows the time itself while the app is away, with a red frame while it runs. A press starts or stops a timer, and stops or continues a stopwatch |
| 7 | Dial function (firmware 0.11) | dial u8, how many functions (up to `dial_modes` in CAPS), then their names, each with a 0 after it. A press switches the dial to its next function, and the key shows that function's name |
| 8 | Unlock key (`unlock` in CAPS) | none. While it is held, keys with type 9 work |
| 9 | Needs the unlock key (`unlock` in CAPS) | then the key's own action, or 0 for none. It runs only while an unlock key is held, otherwise the key flashes red. The deck draws such keys dimmed until then, also when the app is connected |

Key combos and media keys are held for as long as the deck key is held. Dials tap once per click.

## Deck to app

| Type | Name | Payload |
|---|---|---|
| 0x80 | ACK | for-type u8, status u8 (0 ok, 1 bad CRC, 2 bad length, 3 bad argument, 4 storage error, 5 unknown type) |
| 0x84 | CAPS | JSON: model, id, cols, rows, dials, dial_buttons (`yes`, `no`, or `optional` = depends on the encoders fitted), links, battery, screen, layout. Ignore unknown fields |
| 0x92 | DIAL_PRESS | dial u8, down u8. Only sent when dial buttons are turned on |
| 0x83 | STATS | since the last ANIM_STATS: ms passed u32, animation frames drawn u32, pixels drawn u32, ms spent drawing u32, then flash read mode u32 (byte 0 chip status register 2, byte 1 fast mode in use, byte 2 clock divider) |
| 0x82 | META | the stored manifest bytes (empty if none) |
| 0x81 | INFO | protocol u8, cols u8, rows u8, dials u8, tile w u16, tile h u16, storage total u32, storage used u32, mode u8, froze u8, froze-at stage u8, froze-in message u8, safe mode u8, page shown u8, firmware version (ASCII, rest of payload) |
| 0x93 | MIDI_IN | three bytes: a note or control that a program sent to the deck's MIDI port (firmware 0.9; `midi` in CAPS) |
| 0x90 | KEY | key u8, down u8 |
| 0x91 | DIAL | dial u8, clicks i8 (+ = right) |

## V4

The V4 (ESP32-S3, `firmware/MacDeck_V4`) speaks the same protocol. Its CAPS has `"chip":"esp32s3"`, `"links":["usb","wifi","bluetooth"]`, `"battery_level"` (percent, or -1 without a battery), `"charging"`, `"bluetooth"` (`off`, `on` or `paired`) and `"panels"`, the cutouts for information in pixels, `"clock"` (`chip` when it has the clock chip, `memory` when not), `"time_known"`, `"home"` (`off`, `connecting` or `connected`), `"storage"` (`chip`, or `flash` when the pictures are in the controller's own flash), `"blocks"` (which of `battery`, `sensor`, `climate` and `buzz` it found) and `"room"` (degrees Celsius and percent humidity, or null). A new V4 does not know its board: CAPS says `"needs_board":true`, HELLO gives 0 keys, and it takes nothing but HELLO, GET_CAPS, SET_BOARD, REBOOT and the update messages until it has its `layout.json`. Its firmware updates are the ESP32 program itself (`MacDeck_V4.ino.bin`), with the same FW_BEGIN, FW_DATA and FW_END, over USB or Wi-Fi. HELLO's storage figures are capped at 4 GB.

## Bluetooth

V4 only. The deck is a Bluetooth keyboard (HID over GATT, Bluetooth Low Energy), so its stored actions work on a paired computer, tablet or phone without the app. While the cable carries data to a computer, shortcuts go over USB instead. For the app there is a GATT service `6d640001-6d61-6364-6563-6b0000000001` with two characteristics: the app writes to `6d640002-…` and gets the deck's bytes as notifications from `6d640003-…` (same base). Both need a paired, encrypted link, and inside it runs the same handshake and records as on Wi-Fi (below), with the key the app sent with BT_SETUP. Until a key was set, the service lets nobody in. The deck's name is `Mac Deck` and the last four hex digits of its Bluetooth address, which is its serial number plus 2 in the last byte. The cable wins over Wi-Fi, and Wi-Fi over Bluetooth. Over Bluetooth the deck refuses FW_BEGIN, NET_SETUP and SET_BOARD, and the app stores no pictures: it waits for the cable or Wi-Fi for those.

## Wi-Fi

The same frames, inside an encrypted TCP connection to port 47820 of the deck. The deck and the app share a random
32-byte key that the app hands over with NET_SETUP, over USB.

1. App: `MDW1`, 16 random bytes (A).
2. Deck: 16 random bytes (D), then the first 16 bytes of HMAC-SHA256(key, "deck" A D).
3. App: the first 16 bytes of HMAC-SHA256(key, "app" A D).
4. Then records in both directions: length u16 (1 to 1024), that many bytes encrypted with ChaCha20-Poly1305, 16-byte
   tag. The length is the additional data. Keys: HMAC-SHA256(key, "app to deck" A D) and (key, "deck to app" A D).
   The nonce is the number of the record as u64, then four zero bytes.

A wrong proof or tag ends the connection. The deck also ends it after 20 s without a word, and as soon as an app opens
the USB port. To find a deck, send `MDFIND1` to UDP port 47821 of the network's broadcast address; each deck answers
`MDDECK1` and its id.
