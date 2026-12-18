# Hardware

License: CERN-OHL-S-2.0 ([text](LICENSE), [summary](../NOTICE.md)). Parts list and wiring: [build guide](../docs/BUILD.md).

There are three variants, and all of them work with the same app.

| | V3, the original | V4 (untested draft) | Touch edition |
|---|---|---|---|
| Keys | 15 real keys | 3 x 2 up to 10 x 6 real keys | on the touch screen |
| Dials | 2 | up to 6, with push buttons | up to 4 plug-in modules, optional |
| Boards to order | 2 | 2 | none |
| Battery | no | yes, optional | yes, optional |
| Connection | USB, Wi-Fi | USB, Wi-Fi, Bluetooth | USB, Wi-Fi |
| Status | Built and in use | Boards drawn and firmware written, nobody has built one | Planned, not built or tested |

## V3, the original

5 x 3 keys, 2 dials.

| Folder | What |
|---|---|
| [`v3/button-board`](v3/button-board) | Button board V3: 15 keys with a diode each, 2 dials. The zip is ready to upload to a board maker |
| [`v3/main-board`](v3/main-board) | Main board V3: holds the controller and the screen driver. The zip is ready to upload too |
| [`v3/case`](v3/case) | `case.stl`: tray and front in one file, 170 x 90 mm, in millimeters. Separate them in your slicer. The DWG files are drawings of the front |

![Case](v3/case/case.png)

![Button board](v3/button-board/button-board.png)
![Main board](v3/main-board/main-board.png)

The two V3 boards belong together. The wiring is also in the [build guide](../docs/BUILD.md#wiring). The 3D models of the
boards are left out because they contain models from part makers that may not be passed on under this license.

## V4

**An untested draft: nobody has built one yet, and its [firmware](../firmware/MacDeck_V4/README.md) has never run on one.**

Real keys over a screen, with four switches around each key, up to six push dials, storage for pictures, and room for a battery.
You pick the keys and dials on a page, and it draws both boards, with the parts list, the KiCad project and the files for a board
maker: [how to use it](v4/README.md).

![V4, pulled apart](v4/board-maker.png)

## Touch edition

For building a deck without ordering a board: a [Waveshare ESP32-S3-Touch-LCD-5](https://www.waveshare.com/esp32-s3-touch-lcd-5.htm)
in a printed case, with a battery and up to four [push dial modules](https://www.dfrobot.com/product-2575.html) if wanted. It
has another kind of controller, so it needs its own firmware, which does not exist yet.

## Adding a variant

Make a folder next to `v3` with the board files, the case and a parts list, and add its settings to
[`firmware/MacDeck_Firmware/boards`](../firmware/MacDeck_Firmware/boards). [Make your own size](../docs/CUSTOM.md) has the steps.
