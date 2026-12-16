# Hardware

Licence: CERN-OHL-S-2.0 ([text](LICENSE), [summary](../NOTICE.md)). Parts list and wiring: [build guide](../docs/BUILD.md).

Each variant has its own folder. They all run the same firmware, with their own `Board.h`, and the same app.

## V3: 5 x 3 keys, 2 dials

| Folder | What |
|---|---|
| [`v3/button-board`](v3/button-board) | Button board V1.2. The zip is ready to upload to a board maker |
| [`v3/case`](v3/case) | `case.stl`: tray and front in one file, 170 x 90 mm, in millimetres. Separate them in your slicer. The DWG files are drawings of the front |

![Case](v3/case/case.png)

The main board only connects the parts, and the [build guide](../docs/BUILD.md#wiring) has its complete wiring. The 3D models of the
boards are left out because they contain models from part makers that may not be passed on under this licence.

## Adding a variant

Make a folder next to `v3` with the board files, the case and a parts list, and add its settings to
[`firmware/MacDeck_Firmware/boards`](../firmware/MacDeck_Firmware/boards). [Make your own size](../docs/CUSTOM.md) has the steps.
