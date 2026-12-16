# Making a plugin for Mac Deck

A plugin is a small program that adds new kinds of keys. Mac Deck starts it, and the two talk over a WebSocket in JSON. The messages are the ones Elgato documents for [Stream Deck plugins](https://docs.elgato.com/streamdeck/sdk/references/websocket/plugin), so what you learn from that documentation applies here, and one plugin can serve both. Mac Deck is not made by or connected to Elgato, and contains none of its code.

## Using plugins

*Deck settings > Plugins > Get plugins* lists open plugins and installs them with one click. The list is the [catalogue of the OpenAction project](https://openactionapi.github.io/plugins/); the files come from each maker's GitHub page. You can also paste the GitHub address of any plugin there, or drop a `.streamDeckPlugin` file on the window. Plugins written in JavaScript need Node.js: the app offers to fetch it from nodejs.org and keeps it for plugins only.

**The Elgato Marketplace:** Elgato encrypts the plugins it distributes there, so that other programs cannot run them. Mac Deck does not try to get around that. If you like a plugin from there, look whether its maker also publishes it on GitHub or their own page, or ask them to.

## Start from the example

`examples/com.macdeck.example.sdPlugin` is a complete plugin without any libraries: a counter with a settings page that also works on a dial, and a key that draws processor and memory use. It needs [Node.js](https://nodejs.org) 22 or newer.

1. Copy the folder, and give it and the ids in `manifest.json` your own name, such as `com.yourname.thing`.
2. In Mac Deck, open **Deck settings**, **Plugins**, **Install a plugin** and choose your `manifest.json`.
3. Choose your action under **When pressed** on a key.
4. After a change, install it again the same way. Keys keep their settings.

To share it, zip the folder and name the file `something.streamDeckPlugin`.

## What is in the folder

| File | What it is |
| --- | --- |
| `manifest.json` | The name, the program to start (`CodePath`, or `CodePathWin` and `CodePathMac`) and the list of actions |
| The program | A `.js` file, which is started with the `node` installed on the computer, or a program of its own |
| Pictures | PNG, SVG, JPEG or GIF (first frame only), named in the manifest without their ending |
| Settings pages | HTML, named in `PropertyInspectorPath` |

## What works

**To the plugin:** `willAppear`, `willDisappear`, `keyDown`, `keyUp`, `dialDown`, `dialUp`, `dialRotate`, `didReceiveSettings`, `didReceiveGlobalSettings`, `sendToPlugin`, `propertyInspectorDidAppear`, `propertyInspectorDidDisappear`, `deviceDidConnect`, `deviceDidDisconnect`.

**From the plugin:** `setTitle`, `setImage`, `setState`, `showOk`, `showAlert`, `setSettings`, `getSettings`, `setGlobalSettings`, `getGlobalSettings`, `sendToPropertyInspector`, `openUrl`, `logMessage`.

**Not supported, and ignored:** the touch strip above dials (`setFeedback` and the like: this deck has none), `switchToProfile`, `setResources`, `titleParametersDidChange`, `applicationDidLaunch` and `applicationDidTerminate`, plugins inside a sequence of actions, plugins written as a web page, and plugins that Elgato's store has protected.

## Good to know

- Your plugin runs only while the setup has a key or dial that uses it. It is stopped without warning, so save as you go. If it stops by itself four times in quick succession, Mac Deck gives up and says so.
- You only hear about keys on the page the deck is showing.
- A key is redrawn at most ten times a second. Extra pictures are skipped, and the newest one wins.
- A picture or title that the user chose for the key goes before yours.
- Settings are stored in the user's setup and travel along when they export a page. Put passwords and tokens in the global settings, which do not.
- `logMessage` writes to `plugins/<your id>.log` in Mac Deck's settings folder. That is the place to look when something does not work.
- Settings pages run in a frame without access to Mac Deck itself. They cannot open other windows.

## Safety

A plugin has the same rights as any program the user starts, and Mac Deck says so before installing one. The connection is open to this computer only, and turns away any program that does not show the random id a plugin was started with.
