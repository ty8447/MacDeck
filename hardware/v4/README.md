# Mac Deck V4 boards (untested draft)

Real keys over a screen, four switches around each key so that it works wherever it is pressed, up to six push dials, storage for pictures and an optional battery. **Nobody has built it yet, in any size.** The generator and KiCad find no faults in the files, but that does not prove that the deck works. Order it only if you are ready to look for mistakes, and look over the files first.

![The button board, the screen and the main board, pulled apart](board-maker.png)

It is a sandwich of three layers:

1. **Button board** in front: the keys look through its windows. Switches and dials on the front, the chips that read them on the back, above and below the screen. 2 layers.
2. **Screen** in the middle.
3. **Main board** behind: controller, power, storage, and a clock chip that keeps the time while the deck is off. The cable of the screen comes around the lower edge, through a notch, and goes into its socket on the back. 4 layers.

The USB-C socket stands upright at the lower edge of the main board and looks straight out of the back. Its contacts end outside the metal body, where a soldering iron reaches them. A short ribbon with 8 wires joins the two boards. Four M2 standoffs hold them apart.

The keys keep their size, and the boards follow from them: the generator picks the smallest screen that reaches behind all keys.

| Screen | Normal keys (12.7 mm window, up to) | Large keys (17 mm window, up to) |
| --- | --- | --- |
| 4.3 inch, 480 x 272 | 4 x 3 | 4 x 2 |
| 5 inch, 800 x 480 | 5 x 3 | none |
| 7 inch, 800 x 480 | 7 x 4 | 6 x 3 |
| 8 inch, 800 x 600 | 8 x 6 | 6 x 5 |
| 10.1 inch, 1024 x 600 | 10 x 6 | 9 x 5 |

Where the screen has room left beside or above the keys, the button board gets more cutouts. They are for information such as the time or the volume, so that the keys do not have to show it. They need no wires, because they show a part of the same screen. `layout.json` has their places in pixels. The keys stay in the middle, so there is a panel at both sides of them, or none when it would be narrower than 9 mm. With dials at the bottom, the keys move up and the whole free height goes to the panels above the dials. A panel along more than five keys is split, so that the board stays stiff.

The screens and their sizes are at the top of `generator/design.js`. The 8 and 10.1 inch screens need four more voltages, so their main boards have one more power supply, and the 10.1 inch screen has two wires of its own for its lamps. The main board depends only on the screen, so there are five of them for all sizes of button boards. For more rows than columns, turn the deck: 3 x 8 is an 8 x 3 on its side.

## Make your own

[Open the board maker](https://ty8447.github.io/MacDeck/hardware/v4/board-maker.html) in your browser (or save `board-maker.html` and open it from your computer), pick the keys and the dials (none, 2, 4 or 6, at the sides or at the bottom; 6 need a screen of 5 inches at the sides and of 7 inches at the bottom) and press **Make the files**. Below that you can turn the boards around, pull them apart, point at a part to see what it is, and click it to learn more. **View on Board** in that list goes to the parts in the 3D view. A click on a part in the 3D view shows its pins, where each one goes, its main figures and a link to its data sheet. Dots and stripes show which way round it goes. Move that box by its upper part. Click a pin, and everything on its wire lights up in red: as straight broken lines at first, and as the real traces once the files are made. The list has a rough cost in US dollars, from `generator/prices.json`. With a free key from Mouser the page also gets the prices of today. **Only the 3D models to print** makes the models for a fit check without drawing the wires. It works without internet.

Once the files are made, **Review the traces** goes through every wire of both boards, one at a time, and says what it connects, how long and wide it is and how near the next copper is. Tick the ones that look good. With Node.js you can do the same from a terminal:

```
node generator/make.js --grid 5x3 --keys normal --dials 4-sides --out my-board
```

You get:

| File | For |
| --- | --- |
| `button board/`, `main board/` | A folder for each board, with the files below |
| `gerber/` | Board files and drill files for a board maker. 0.15 mm wires, 0.3 mm holes |
| `board maker limits.csv` | The board next to the limits of JLCPCB and PCBWay |
| `parts.csv`, `positions.csv` | Parts to buy and where a machine places them |
| `front.svg`, `back.svg`, `circuit.svg` | Pictures |
| `MacDeck-button.kicad_pro`, `MacDeck-main.kicad_pro` | The projects for KiCad 9 or newer, with their own part library (`MacDeck.kicad_sym`, `MacDeck.pretty`) |
| `altium.txt`, `.PrjPcb` | For Altium Designer, see below |
| `layout.json` | Key positions and pins for the firmware |
| `also needed.csv` | Screen, ribbon, standoffs and the rest |
| `fit check/` | 3D models (STL) of both boards, the screen, a dial and the spacers. Print them to see if everything fits before you order |

The generator checks distances and connections on its own and stops if anything is wrong.

## Order the boards

The boards are drawn for the standard service of [JLCPCB](https://jlcpcb.com/capabilities/pcb-capabilities) and [PCBWay](https://www.pcbway.com/capabilities.html). The generator compares wires, spaces, holes, the coating between pads, the printing and the size with the limits on those pages, as of 17 December 2026, and stops if a board is below them. They are in `generator/limits.js`, if a maker changes them.

Make a zip file of the `gerber` folder of each board and order FR-4, 1.6 mm thick, 1 oz copper, black. The button board has 2 layers, the main board has 4: front, ground, 3.3 V, back.

Both makers cut the outside and the cutouts to within 0.2 mm, and the board can be 10 % thicker or thinner. Leave 0.3 mm of room in a case and around the keys.

## Open it in KiCad

Open the `.kicad_pro` file of a board. In the board editor, press `B` once: it fills the copper of the planes and of the shield. Then run **Inspect > Design Rules Checker**.

## Open it in Altium Designer

1. Write the folder of one board into a text file named `job.txt` next to `generator/altium/MacDeck.PrjScr`.
2. In Altium, open `MacDeck.PrjScr` and run `MacDeck > Run`. It draws the circuit and the board and saves them in that folder. Do the same for the other board.
3. `Check.PrjScr` runs Altium's rule check and writes `altium-check.txt`.

The ground copper on the two outer sides is only in the Gerber files and in the KiCad project. In Altium, place a polygon for GND on both sides. The script has not been run in Altium since the design became two boards, and its rules have changed since.

## Solder it

- The small parts are 0603 or larger with long pads, and there is about 1.2 mm between most of them. Capacitors, coils and diodes of the power supplies sit closer to their chip, because they only work there.
- U2, U5, U6 and U7 have pads under them, and U13 on the two largest boards has one. They need a stencil and a hot plate or hot air, or a board maker who places them.
- The white frame on the back of the button board is the outline of the screen, its picture side faces the board. The broken line on the back of the main board shows where the cable lies.
- Put a thin sheet of tape or foam between the metal back of the screen and the main board.
- The ribbon between the boards needs its contacts on opposite sides at the two ends.
- Compare + and - of your battery with the board before you plug it in. The plugs are the same everywhere, the wires are not.

## Connections

The deck is meant to work three ways, each on its own or several at once. The board needs nothing more for this: the controller, an ESP32-S3, has Wi-Fi and Bluetooth with one antenna, and the area in front of it is kept free of copper on both boards.

| | USB cable | Wi-Fi | Bluetooth |
| --- | --- | --- | --- |
| Shortcuts, media keys | yes | through the app | yes, also without the app, as a wireless keyboard |
| Keys and dials to the app | yes | yes | yes |
| Changing pages, live values, timers | yes | yes | yes |
| Storing new pictures | fast | fast | slow: use the cable or Wi-Fi for that |
| Power | from the cable | battery | battery |

The [V4 firmware](../../firmware/MacDeck_V4/README.md) does all three. Bluetooth here is Bluetooth Low Energy, the only kind the ESP32-S3 has. Windows 10 and 11, macOS, Linux, iPads and Android pair with it as a keyboard. A page of new pictures is a few hundred kilobytes, which takes far longer over Bluetooth than over Wi-Fi, so the app sends pictures over the cable or Wi-Fi when it can, and over Bluetooth only the rest.

## Optional blocks

The deck works with only the controller, its power supply, USB, the screen and its lamps, the ribbon and the key chips. Everything else is a block of its own in a dashed box with its name on the board, so you can solder it now, add it later or leave it out. The firmware looks for each block at power-on. On the page, untick a block and the parts list, the price and the 3D view leave it out; the boards stay the same.

| Block | Board | What it adds | Without it |
| --- | --- | --- | --- |
| Battery | main | Runs without a cable: socket, gauge (MAX17048), the power button, and a transistor that keeps a battery wired the wrong way round from doing harm. The charger stays, because USB power goes through it | Runs from the cable |
| Clock | main | Keeps the time while the deck is off (BM8563 or PCF8563 with a 32.768 kHz crystal, under a dollar together) | The time comes from the app or the internet after each start |
| Picture storage | main | A micro SD card for pictures and animations, in a socket at the edge of the board (Molex 104031-0811). Any card from 1 to 32 GB; the deck formats it the first time, so use an empty one | Pictures go into the controller's own flash: about 24 MB |
| Light and hand sensor | button, front | Brightness follows the room, the screen wakes when a hand comes near and dims when nobody is there (APDS-9960). The case needs a small opening in front of it | Brightness stays as set |
| Temperature and humidity | button, front | For Home Assistant and the app (SHT40). It is only 1.5 mm: best left to the board maker's assembly | |
| Key buzz | main | A click you can feel (DRV2605L and a 10 mm coin motor or a linear one on two wires) | |
| Status light | main | Green: on while connected, a short blink while charging | |
| I2C port | main | A Qwiic or STEMMA QT socket for more sensors, plugged in without soldering | |

All of them sit on the two I2C wires that the boards already share, so none takes a pin of the controller.

## Without a computer

The main board has a clock chip (BM8563, the same as the NXP PCF8563) with its crystal on the same two I2C wires as the battery gauge, so it needs no pin of the controller. Two diodes give it 3.3 V or the battery, whichever is higher. It takes about a quarter of a microamp while the deck is off, so it keeps the time for as long as the battery holds charge. Without a battery it keeps the time while the deck has power, and the app or the internet sets it again. Clock and date keys then show the real time on the deck alone.

On Wi-Fi the deck can also talk to Home Assistant by itself, with no computer: every key and dial shows up there as an event for automations, and the battery as a sensor. Bluetooth stays free to be the keyboard of a computer at the same time. See the [firmware](../../firmware/MacDeck_V4/README.md#home-assistant).

## Use it

- **POWER** is for battery use: one press turns the deck on, the next one turns it off. With a USB cable it is always on.
- **BOOT** and **RESET** are only for rescue. The controller loads new firmware over USB on its own.

## Still to prove

- The land patterns of all parts, best against real parts.
- The [firmware](../../firmware/MacDeck_V4/README.md) is written but has never run on a V4, so USB, Wi-Fi and Bluetooth are all still to test.
- The power supply of the 8 and 10.1 inch screens, and how fast the controller can draw on them. Both are near the limit of what it can do.
- The screen cables. Their width, length and contacts come from the drawings of the five screens below. Another screen of the same size can have another cable: compare it before you order. If a cable is longer or stiffer than planned, its socket sits in the wrong place.
- The power button and its chip.
- The clock chip on the battery while the deck is off. Boards made before December 2026 have an RV-3028-C7 there instead, and a soldered 512 MB storage chip instead of the card; the firmware knows both.
- The optional blocks, and the deck without each of them.
- How fast the storage is. It has all four data wires, and its maker promises at least 8 MB/s for writing. The pictures of a page should stay in the memory of the controller, so that a key press never waits for the storage.
- Wi-Fi and Bluetooth range next to the metal back of the screen.

The pictures of the parts on the page are drawn from the 3D models of the KiCad libraries (CC BY-SA 4.0).

## Screens it was drawn for

| Size | Screen | Cable: widest part, length |
| --- | --- | --- |
| 4.3 inch | CH430WQ12A-T | 47 mm, 45.9 mm |
| 5 inch | KD50G21-40NT-A1 | 49 mm, 48.8 mm |
| 7 inch | NHD-7.0-800480EF-ATXL | 75 mm, 71 mm |
| 8 inch | GT080S0M-N11-1QP0 | 29 mm, 80 mm |
| 10.1 inch | E101GB-RW200-R | 38 mm, 66 mm |

## Why there are no diodes

In a matrix, where keys share wires, diodes keep the keys apart. Here every key has its own wire to one of the reading chips (TCA9555), so keys cannot mix, and any number can be pressed at once.
