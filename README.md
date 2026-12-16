<p align="center"><img src="app/app-icon.png" width="160" alt="The Mac Deck logo"></p>

# Mac Deck

An open source control deck that you build yourself. Every key is a small screen, the dials turn and push, and a light app for
Windows, macOS and Linux decides what they do. One app and one firmware run every size, from a few keys up to 10 x 6 or 8 x 8.

![The example page](app/demo/preview.png)

- **Keys that do things:** shortcuts, text, programs, websites, media, sounds, OBS, several steps in a row, folders, profiles per program.
- **Keys that show things:** what is playing with its cover, processor, memory, network, ping, sound level and loudness (LUFS),
  weather, your next meeting with one press to join it, clocks, timers, a focus timer, or a value from any web address.
- **Music, light and Adobe:** the deck is a MIDI device for FL Studio, Ableton Live and others, and sends OSC to lighting consoles and
  show control. There are buttons for Photoshop, Premiere and more ([how](docs/MUSIC_AND_LIGHT.md)).
- **More than 250 premade buttons**, with live ones among them. What a button still needs is outlined in red, and your own buttons go in the same list.
- **Templates** for whole pages: streaming, music, meetings, video editing and more, and you can make your own.
- **Moving icons:** about 90 ready ones, and an icon editor with layers, several movements on top of each other, and key frames.
  Open an icon again later and change it.
- **Page backgrounds** with colors, a picture or a watermark behind all keys.
- **Nothing changes by accident:** a key goes to the deck when you press Save, Cancel takes your changes back, and there is undo.
- **Languages:** English, Spanish, French, German and Portuguese. Corrections are welcome: the texts are in [app/src/lang](app/src/lang).
- **Several decks** on one computer, by USB or by Wi-Fi.
- **Plugins:** install open Stream Deck plugins with one click. Protected ones from the Elgato Marketplace do not work ([why](app/PLUGINS.md)).
- Made to stay out of the way: it sits in the tray, and the deck works as a normal USB keyboard even without the app.

## Hardware variants

The firmware describes the deck to the app, so the app needs no change for a new variant. Yours is one settings file away.

| Variant | Keys and dials | Status |
|---|---|---|
| [V3, the original](hardware/README.md#v3-the-original) | 5 x 3 real keys, 2 dials, USB and Wi-Fi | Built and in use |
| [V4](hardware/README.md#v4) | 5 x 3 real keys, 2 push dials, battery, one slim board | Being designed |
| [Touch edition](hardware/README.md#touch-edition) | A ready-made touch screen in a printed case, up to 4 plug-in dials | Planned. No firmware yet |
| [Your own size](docs/CUSTOM.md) | up to 10 x 6 or 8 x 8 keys, 0 to 4 dials | Firmware and app ready, with a 5 x 5 example. You design the board and case |

## How it was tested

| What | How |
|---|---|
| Keys, dials, screen, pictures, animations | On a V3 deck with Windows 11. Animations reach 108 frames per second in total with all 15 keys moving |
| Firmware updates | On a V3 deck: normal updates, a version that freezes and one that crashes at start-up. The deck went back to the working version by itself both times |
| Storage | On a V3 deck: 60 writes in a row with restarts, then everything read back |
| Windows, macOS and Linux apps | Every change is built and tested on all three by [GitHub Actions](https://github.com/ty8447/MacDeck/actions), which also starts the app and has it fill a simulated deck |
| Other sizes, several decks, the Wi-Fi link | With simulated decks: 10 x 6, 8 x 8 with four dials, 5 x 5, 8 x 3 with three dials and 3 x 2 without dials |

You can run the same simulator without any hardware: see [app/README.md](app/README.md).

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
