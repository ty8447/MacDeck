# Installing the app

Get the newest files from the [Releases](https://github.com/ty8447/MacDeck/releases) page.

**Windows 10 or 11:** run `Mac Deck_…_x64-setup.exe`. It is not signed, so Windows may say "Windows protected your PC":
choose *More info*, then *Run anyway*.

**macOS:** open `Mac Deck_….dmg` and drag the app to Applications. It is not signed with an Apple account, so the first start is
refused. Open *System Settings > Privacy & Security*, scroll down and choose *Open Anyway*. macOS asks once whether Mac Deck may
control Spotify or Music; that is for showing what is playing.

**Linux:** Debian, Ubuntu and relatives: install the `.deb`. Fedora and relatives: the `.rpm`. Anything else: the `.AppImage`; make it
executable first. The AppImage cannot set the permission to use the deck, so copy
[70-macdeck.rules](../app/src-tauri/linux/70-macdeck.rules) to `/etc/udev/rules.d/` and plug the deck in again. Now playing needs
`playerctl`. On GNOME the tray icon needs the extension *AppIndicator*; without it, start Mac Deck again to open its window.
Pages that follow the program in front work on X11; on Wayland only for programs that still use X11.

Then plug in the deck. The app finds it and a short guide checks the screen, the keys and the dials.

## A new controller without firmware

1. Press the button on the Arduino twice quickly. A drive named `RPI-RP2` appears.
2. Copy `MacDeck_Firmware_….uf2` from the Releases page onto it. The deck restarts by itself.

Later updates are one click in the app. The deck goes back to its old firmware by itself if a new one does not work.
