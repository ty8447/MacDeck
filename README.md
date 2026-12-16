# Mac Deck

A control deck you build yourself: 15 keys that are small screens, 2 dials, and a light app for Windows, macOS and Linux.
Or [another size](docs/CUSTOM.md), such as 5 x 5: you describe your deck in one file, and the app adapts.

![The example page](app/demo/preview.png)

- **Keys that do things:** shortcuts, text, programs, websites, media, sounds, OBS, several steps in a row, folders, profiles per program.
- **Keys that show things:** what is playing with its cover, processor, memory, network, ping, sound level and loudness (LUFS),
  weather, your next meeting with one press to join it, clocks, timers, a focus timer, or a value from any web address.
- **Templates** for streaming, music, meetings, video editing and more, and you can make your own.
- **Several decks** on one computer, by USB or by Wi-Fi.
- **Plugins:** install open Stream Deck plugins with one click. Protected ones from the Elgato Marketplace do not work ([why](app/PLUGINS.md)).
- Made to stay out of the way: it sits in the tray, and the deck works as a normal USB keyboard even without the app.

## What has been tried

This is version 1. It was built and used on one deck and one Windows 11 computer. Please know before you start:

- Other sizes than 5 x 3, several decks at once, the live values and Wi-Fi were tested against a simulated deck, not yet with real ones. Nor has firmware 0.7 been on a real deck yet. The plugins of other makers have not been tried one by one.
- The **macOS** and **Linux** apps are built and tested automatically, but nobody has used them with a real deck yet. Sound meters
  and mouse actions are Windows only. The Mac also has no per-app volume, no switching of sound devices and no graphics card load;
  on Linux that load shows for AMD cards.
- The installers are not signed, so Windows and macOS warn you the first time. [How to install](docs/INSTALL.md).
- The design files of the **main board** are not here yet. The [build guide](docs/BUILD.md) has its complete wiring.

## Where to start

| | |
|---|---|
| I want to build one | [docs/BUILD.md](docs/BUILD.md) |
| I have one and want the app | [docs/INSTALL.md](docs/INSTALL.md) |
| I want another number of keys or dials | [docs/CUSTOM.md](docs/CUSTOM.md) |
| I want to change the app | [app/README.md](app/README.md) |
| I want to write a plugin | [app/PLUGINS.md](app/PLUGINS.md) |
| I want to change the firmware or talk to the deck | [firmware/MacDeck_Firmware/PROTOCOL.md](firmware/MacDeck_Firmware/PROTOCOL.md) |

The next hardware version is being made on the branch `prototype-2`.

## Licence

Open for everyone to use and build upon, and it has to stay that way: keep the credit, and publish what you change under the
same licence. Software: GPL-3.0. Board and case: CERN-OHL-S-2.0. [The details](NOTICE.md).

Not connected to Elgato or Apple. Stream Deck is a trademark of Corsair/Elgato. Weather data by [Open-Meteo.com](https://open-meteo.com).
Icons by [Lucide](https://lucide.dev).
