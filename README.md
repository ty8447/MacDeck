<p align="center"><img src="app/app-icon.png" width="160" alt="The Mac Deck logo"></p>

# Mac Deck

An open source control deck that you build yourself. Every key is a small screen, the dials turn and push, and a light app for
Windows, macOS and Linux decides what they do. One app and one firmware run every size, from a few keys up to 10 x 6 or 8 x 8.

<p align="center"><img src="app/demo/preview.png" alt="Example Pages"></p>

- **Keys that do things:** shortcuts, text, programs, websites, media, sounds, OBS, several steps in a row, folders, profiles per program.
- **Keys that show things:** what is playing with its cover, processor, memory, network, ping, sound level and loudness (LUFS),
  weather, your next meeting with one press to join it, clocks, timers, a focus timer, or a value from any web address.
- **Music, light and Adobe:** the deck is a MIDI device for FL Studio, Ableton Live and others, and sends OSC to lighting consoles and
  show control. There are buttons for Photoshop, Premiere and more ([how](docs/MUSIC_AND_LIGHT.md)).
- **More than 250 premade buttons**, with live ones among them. Save your own buttons in the same list, and share them as files.
  Drag them onto the keys.
- **One key, several jobs:** different actions for press, hold, double and triple press, several steps in a row, or a recording
  of the mouse that plays once, many times or until you stop it (Windows).
- **Hold to confirm:** a key can count down with a ring before it acts, and letting go cancels it.
- **Unlock key:** keys you do not want to press by accident stay dimmed and do nothing until you hold an unlock key, also on the deck without the app.
- **Works with the lock screen**: choose which keys work while the computer is locked.
- **Templates** for whole pages: streaming, music, meetings, video editing and more, and you can make your own.
- **Moving icons:** about 90 ready ones, and an icon editor with layers, several movements on top of each other, and key frames.
  Open an icon again later and change it.
- **Page backgrounds** with colors, a picture or a watermark behind all keys.
- **Nothing changes by accident:** a key goes to the deck when you press Save, Cancel takes your changes back, and there is undo.
- **Languages:** English, Spanish, French, German and Portuguese. Corrections are welcome: the texts are in [app/src/lang](app/src/lang).
- **Several decks** on one computer, by USB or by Wi-Fi.
- **Plugins:** install open Stream Deck plugins with one click. Protected ones from the Elgato Marketplace do not work ([why](app/PLUGINS.md)).
- Made to stay out of the way: it sits in the tray, and the deck works as a normal USB keyboard even without the app.

## Make the boards in your size

**[Open the board maker](https://ty8447.github.io/MacDeck/hardware/v4/board-maker.html)** in your browser. Pick
the number of keys and dials and the extras you want, and it draws both boards, checks them, and gives you the files to order them
from JLCPCB or PCBWay, a parts list with prices, and a 3D view. Everything runs in your browser, nothing is uploaded, and the page also works saved to your computer without internet. [More about it](hardware/v4/README.md).

[![The board maker](hardware/v4/board-maker.png)](https://ty8447.github.io/MacDeck/hardware/v4/board-maker.html)

## Hardware variants

The firmware describes the deck to the app, so the app needs no change for a new variant. Yours is one settings file away.

| Variant | Keys and dials | Status |
|---|---|---|
| [V3, the original](hardware/README.md#v3-the-original) | 5 x 3 real keys, 2 dials, USB and Wi-Fi | Built and in use |
| [V4](hardware/README.md#v4) | 3 x 2 up to 10 x 6 real keys, up to 6 push dials, battery | Untested draft. [A page makes the boards in your size](hardware/v4/README.md). [Firmware](firmware/MacDeck_V4/README.md) written, never run on one |
| [Touch edition](hardware/README.md#touch-edition) | A ready-made touch screen in a printed case, up to 4 plug-in dials | Planned. No firmware yet |
| [Your own size](docs/CUSTOM.md) | up to 10 x 6 or 8 x 8 keys, 0 to 4 dials | Firmware and app ready, with a 5 x 5 example. You design the board and case |

## What each system supports

| | Windows | macOS | Linux |
|---|---|---|---|
| Shortcuts, text, programs, web, OBS, plugins, timers, now playing | yes | yes | yes |
| System volume and mute | yes | yes | yes |
| Volume per program, switching sound devices | yes | no | yes |
| Sound meters (level and LUFS), mouse actions | yes | no | no |
| Graphics card load | yes | no | AMD |
| MIDI from the deck, OSC | yes | yes | yes |
| Shortcuts while the deck is on Wi-Fi without its cable | yes | no | no |

The installers are not signed, so Windows and macOS ask for confirmation the first time: [how to install](docs/INSTALL.md).

## Where to start

| | |
|---|---|
| I want to build one | [docs/BUILD.md](docs/BUILD.md) |
| I want boards in my own size | [The board maker](https://ty8447.github.io/MacDeck/hardware/v4/board-maker.html) |
| I have one and want the app | [docs/INSTALL.md](docs/INSTALL.md) |
| I want to use it with music programs, lighting consoles or Adobe programs | [docs/MUSIC_AND_LIGHT.md](docs/MUSIC_AND_LIGHT.md) |
| I want another number of keys or dials | [docs/CUSTOM.md](docs/CUSTOM.md) |
| I want to change the app | [app/README.md](app/README.md) |
| I want to write a plugin | [app/PLUGINS.md](app/PLUGINS.md) |
| I want to change the firmware or talk to the deck | [firmware/MacDeck_Firmware/PROTOCOL.md](firmware/MacDeck_Firmware/PROTOCOL.md) |

## License

Open for everyone to use and build upon, and it has to stay that way: keep the credit, and publish what you change under the
same license. Software: GPL-3.0. Board and case: CERN-OHL-S-2.0. [The details](NOTICE.md).

Not connected to Elgato or Apple. Stream Deck is a trademark of Corsair/Elgato. Weather data by [Open-Meteo.com](https://open-meteo.com).
Icons by [Lucide](https://lucide.dev).
