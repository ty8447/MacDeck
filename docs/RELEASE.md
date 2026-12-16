The first public version: app for Windows, macOS and Linux, deck firmware 0.7.0, button board and case.
Not only for 15 keys: [make your own size](https://github.com/ty8447/MacDeck/blob/main/docs/CUSTOM.md), such as 5 x 5.

- **Windows:** the file ending in `x64-setup.exe`
- **macOS (Apple and Intel):** the file ending in `.dmg`. Built and tested automatically, not yet used with a real deck
- **Linux:** `.deb`, `.rpm` or `.AppImage`. Built and tested automatically, not yet used with a real deck
- **The deck:** the `.uf2` file, only needed for a new controller. The app updates decks that already work.
  Firmware 0.7.0 has only run on simulated decks so far; 0.6.0 was tested on a real one, and an update from it that fails is undone by the deck itself

The installers are not signed, so your computer warns you the first time: see [Installing](https://github.com/ty8447/MacDeck/blob/main/docs/INSTALL.md).
