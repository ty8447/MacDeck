# Music programs, lighting consoles and Adobe programs

Premade buttons for all of these are in the app: click an empty key, then look under **Music production**,
**Lighting and shows** and **Adobe**. Dials have presets for MIDI and OSC too.

## MIDI: FL Studio, Ableton Live and others

From firmware 0.9.0 on, the deck itself is a MIDI device called "Mac Deck" while its USB cable is plugged in. MIDI keys
work without the app, like shortcuts do. Keys light up when the program reports that something is on, for example while it plays.

The premade buttons speak Mackie Control, which most music programs understand as it is:

| Program | Where to set it |
|---|---|
| Ableton Live | Settings > Link, Tempo & MIDI: choose MackieControl as control surface, with Mac Deck as input and output |
| FL Studio | Options > MIDI settings: enable Mac Deck as input and output with the same port number, controller type Mackie Control Universal |
| Others | Look for "control surface" or "Mackie Control" in their settings |

For anything else, use **MIDI note**, **MIDI switch** or the **MIDI knob** preset, and the program's own MIDI Learn. A key can also send to another MIDI port of the computer.

## OSC: lighting consoles and show control

OSC messages go over the network. Type the address of the console in the key; leave it empty if the program runs on this computer.

| Program | Setting it needs | Usual port |
|---|---|---|
| ETC Eos family | OSC receive switched on under Setup > System > Show Control | 8000 |
| grandMA3 | Menu > In & Out > OSC, with Receive Command on. The buttons use the address `/cmd` | 8000 |
| QLab 5 | OSC access without a passcode, under Workspace Settings > Network > OSC Access | 53000 |
| Resolume | OSC input switched on in the preferences | 7000 |
| REAPER | Settings > Control/OSC/web: add an OSC control surface | 8000 |

Any other OSC program works with the **OSC message** button. Values are separated by spaces: `1` is a whole number, `1.0` has
decimals, and `"in quotes"` is text. A dial can move a level from 0 to 1.

## Adobe programs

The buttons are shortcuts of Photoshop, Premiere Pro, After Effects, Illustrator, Lightroom and Audition as they are after
installing. If you changed yours, change them in the key as well. A page can open by itself with the program: see
"Switch to this page for" above the keys.

## What was tested

The messages themselves were checked with a simulated deck and automatic tests. They were not tried with each of these
programs and consoles yet. Please [report](https://github.com/ty8447/MacDeck/issues) what works and what does not.
