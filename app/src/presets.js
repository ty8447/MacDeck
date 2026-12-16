// Premade buttons, in the short form of templates.js. More fields than there:
// color (icon), bg, words (for the search), fx (movement), onFx (movement while it is on), live_opt.
const APP = (name, icon, win, mac, words, more) => [name, words, T(name, icon, prog(win, `/Applications/${mac}.app`), more)];
const SITE = (name, icon, url, words, more) => [name, words || '', T(name, icon, web('https://' + url), more)];
const KEYS = (name, icon, mods, key, words, more) => [name, words || '', T(name, icon, hot(mods, key), more)];
const WIN_OP = (name, icon, op, words, more) => [name, words || '', T(name, icon, { type: 'window', op }, more)];
const SHOW = (live, title, more) => { const l = LIVE.find((x) => x[0] === live); return l && [l[1], l[3], L(live, title, more)]; };
const IS_LINUX = !IS_WIN && !IS_MAC;
const OSC = (name, icon, port, address, args, words, { up, ...more }) => [name, 'osc ' + words, T(name, icon, { type: 'osc', host: '', port, address, args, ...(up ? { release: up } : {}), step: 0 }, more)];
const CS = TC | SHIFT, WINKEY = 8, MZ = IS_MAC ? 10 : ALT;   // Zoom: Cmd+Shift on a Mac, else Alt
const FX = { amber: '#ffc93d', red: '#ff6b6b', green: '#3ddc84', blue: '#6db3ff', violet: '#b98cff', pink: '#ff8ac2', orange: '#ff9f55', teal: '#4ddbe0' };

const PRESETS = [
  ['Live information', '', [
    SHOW('time24'), SHOW('time12'), SHOW('clock'), SHOW('date'), SHOW('weather'), SHOW('meeting', '', { action: { type: 'join' } }),
    SHOW('cpu'), SHOW('gpu'), SHOW('ram'), SHOW('disk'), SHOW('down'), SHOW('up'), SHOW('ping'), SHOW('song'), SHOW('cover', '', { action: PLAY }),
    SHOW('volume', 'Volume'), SHOW('level'), SHOW('lufs'), SHOW('value'),
    IS_WIN && ['Microphone level', 'sound meter db voice', L('level', 'Mic', { live_opt: 'mic' })],
    ['Ping a game server', 'latency lag address', L('ping', 'Server')], ['What dial 1 does', 'knob', L('dial1', 'Dial 1', { action: { type: 'dial_next', dial: 0 } })], ['What dial 2 does', 'knob', L('dial2', 'Dial 2', { action: { type: 'dial_next', dial: 1 } })],
  ]],
  ['Music and sound', FX.green, [
    ['Play / pause', 'music video resume', PLAY_KEY], ['Next song', 'track skip', T('', 'skip-forward', med(0xB5))], ['Previous song', 'track back', T('', 'skip-back', med(0xB6))], ['Stop', 'music', T('', 'square', med(0xB7))],
    ['Louder', 'volume up', T('', 'volume-2', med(0xE9), { more: { repeat: true } })], ['Quieter', 'volume down', T('', 'volume-1', med(0xEA), { more: { repeat: true } })], ['Mute sound', 'volume silent', MUTE_KEY],
    ['Mute microphone', 'mic voice discord', { ...MIC_KEY, onFx: 'blink' }],
    ['Play a sound', 'soundboard effect mp3 wav', T('Sound', 'eighth-notes', { type: 'sound', path: '', volume: 80 }, { onFx: 'pulse', on: 'Sound' })], ['Stop all sounds', 'soundboard silence', T('Silence', 'volume-off', { type: 'sound', path: '', volume: 80, mode: 'silence' })],
    !IS_MAC && ['Next sound output', 'headphones speaker device switch', T('Output', 'headphones', { type: 'sound_device', id: '', name: '', input: false })], !IS_MAC && ['Next microphone', 'input device switch', T('Mic input', 'mic', { type: 'sound_device', id: '', name: '', input: true })],
    !IS_MAC && ['App in front louder', 'volume program mixer', T('App +', 'volume-2', { type: 'app_volume', app: '', change: 4 })], !IS_MAC && ['App in front quieter', 'volume program mixer', T('App -', 'volume-1', { type: 'app_volume', app: '', change: -4 })], !IS_MAC && ['Mute the app in front', 'volume program mixer', T('App mute', 'volume-x', { type: 'app_volume', app: '', change: 0 })],
  ]],
  ['Streaming and recording', FX.red, [
    ['Record', 'obs recording start stop', T('Record', 'circle-dot', obs('record'), { on: 'REC', onFx: 'pulse' })], ['Pause recording', 'obs', T('Pause', 'pause', obs('pause'), { on: 'Paused', onFx: 'blink' })], ['Go live', 'obs stream twitch youtube start stop', T('Go live', 'radio', obs('stream'), { on: 'LIVE', onFx: 'pulse' })],
    ['OBS scene', 'switch', T('Scene', 'monitor', obs('scene'), { on: 'Scene' })], ['Mute OBS source', 'audio game music', T('Source', 'volume-2', obs('mute'), { on: 'Muted' })], ['Virtual camera', 'obs webcam', T('Camera', 'camera-off', obs('virtual_cam'), { on: 'Camera' })], ['Save replay', 'obs clip', T('Replay', 'rotate-ccw', obs('save_replay'))],
    ['Be right back scene', 'obs pause break', T('BRB', 'coffee', obs('scene'), { on: 'BRB', onFx: 'swing' })], ['Starting soon scene', 'obs begin', T('Starting', 'hourglass', obs('scene'), { on: 'Starting', onFx: 'flip' })], ['Ending scene', 'obs end goodbye', T('Ending', 'hand', obs('scene'), { on: 'Ending' })],
    SITE('Twitch dashboard', 'layout-dashboard', 'dashboard.twitch.tv', 'stream manager', { title: 'Twitch' }), SITE('YouTube Studio', 'clapperboard', 'studio.youtube.com', 'stream video', { title: 'Studio' }), ['OBS Studio', 'open program', T('OBS', 'video', prog('C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\OBS Studio\\OBS Studio (64bit).lnk', '/Applications/OBS.app'))],
  ]],
  ['Calls and meetings', FX.teal, [
    ['Join the next meeting', 'zoom teams meet call calendar', T('Join', 'video', { type: 'join' })],
    KEYS('Discord mute', 'mic-off', CS, 'KeyM', 'voice microphone'), KEYS('Discord deafen', 'headphones', CS, 'KeyD', 'voice'),
    KEYS('Teams mute', 'mic-off', CS, 'KeyM', 'microphone'), KEYS('Teams camera', 'video-off', CS, 'KeyO', 'webcam', { title: 'Teams cam' }), KEYS('Teams raise hand', 'hand', CS, 'KeyK', '', { title: 'Hand' }), KEYS('Teams share screen', 'screen-share', CS, 'KeyE', '', { title: 'Share' }), KEYS('Teams leave', 'phone-off', CS, 'KeyH', 'hang up call', { title: 'Leave', color: FX.red }),
    KEYS('Zoom mute', 'mic-off', MZ, 'KeyA', 'microphone'), KEYS('Zoom camera', 'video-off', MZ, 'KeyV', 'webcam', { title: 'Zoom cam' }), KEYS('Zoom share screen', 'screen-share', MZ, 'KeyS', '', { title: 'Share' }), KEYS('Zoom raise hand', 'hand', IS_MAC ? 4 : ALT, 'KeyY', '', { title: 'Hand' }),
    KEYS('Meet mute', 'mic-off', TC, 'KeyD', 'google microphone'), KEYS('Meet camera', 'video-off', TC, 'KeyE', 'google webcam', { title: 'Meet cam' }),
  ]],
  ['Programs', FX.blue, [
    ['Open a program or file', 'launch start app game exe', T('Open', 'rocket', web(''))], ['Open a folder', 'directory files explorer finder', T('Folder', 'folder-open', web(''), { color: '#ffc95c' })],
    ...(IS_LINUX ? [] : [['Downloads', IS_MAC ? '~/Downloads' : 'shell:Downloads', 'download'], ['Documents', IS_MAC ? '~/Documents' : 'shell:Personal', 'file-text'], ['Pictures', IS_MAC ? '~/Pictures' : 'shell:My Pictures', 'image']].map(([n, t, icon]) => [`${n} folder`, 'directory files', T(n, icon, web(t), { color: '#ffc95c' })])), ['Close a program', 'quit exit', T('Close', 'square-x', { type: 'close_app', app: '', force: false })],
    IS_WIN && ['File Explorer', 'folder files', T('Files', 'folder', web('explorer.exe'))], IS_WIN && ['Task Manager', 'processes performance', T('Tasks', 'activity', hot(CS, 'Escape'))], IS_WIN && ['Calculator', 'calc', T('Calc', 'calculator', web('calc.exe'))], IS_WIN && ['Notepad', 'notes text', T('Notes', 'notebook-pen', web('notepad.exe'))], IS_WIN && ['Windows settings', 'options', T('Settings', 'settings', web('ms-settings:'))], IS_WIN && ['Bluetooth settings', 'devices', T('Bluetooth', 'bluetooth', web('ms-settings:bluetooth'))], IS_WIN && ['Sound settings', 'devices volume', T('Sound', 'sliders-horizontal', web('ms-settings:sound'))], IS_WIN && ['Display settings', 'screen monitor', T('Display', 'monitor-cog', web('ms-settings:display'))],
    IS_WIN && ['Paint', 'draw picture', T('Paint', 'palette', web('mspaint.exe'))], IS_WIN && ['Terminal', 'command line powershell', T('Terminal', 'terminal', web('wt.exe'))],
    IS_MAC && ['Finder', 'files folder', T('Finder', 'folder', web('/System/Library/CoreServices/Finder.app'))], IS_MAC && ['Calculator', 'calc', T('Calc', 'calculator', web('/System/Applications/Calculator.app'))], IS_MAC && ['Notes', 'text', T('Notes', 'notebook-pen', web('/System/Applications/Notes.app'))], IS_MAC && ['System Settings', 'options', T('Settings', 'settings', web('/System/Applications/System Settings.app'))], IS_MAC && ['Activity Monitor', 'processes', T('Activity', 'activity', web('/System/Applications/Utilities/Activity Monitor.app'))], IS_MAC && ['Terminal', 'command line', T('Terminal', 'terminal', web('/System/Applications/Utilities/Terminal.app'))],
    (IS_WIN || IS_MAC) && APP('Discord', 'messages-square', 'discord:', 'Discord', 'chat voice'), (IS_WIN || IS_MAC) && APP('Spotify', 'eighth-notes', 'spotify:', 'Spotify', 'music'), (IS_WIN || IS_MAC) && APP('Steam', 'gamepad-2', 'steam:', 'Steam', 'games'), (IS_WIN || IS_MAC) && APP('Visual Studio Code', 'code-xml', 'vscode:', 'Visual Studio Code', 'editor programming', { title: 'Code' }),
    ['Run a command', 'terminal script shell', T('Command', 'square-terminal', { type: 'command', command: '', show: false })], ['Web request', 'webhook smart home api http', T('Webhook', 'webhook', { type: 'web', url: '', post: false, body: '' })],
  ]],
  ['Websites', FX.blue, [
    ['Open a website', 'link internet browser', T('Website', 'globe', web(''))], SITE('YouTube', 'circle-play', 'www.youtube.com', 'video', { color: FX.red }), SITE('YouTube Music', 'eighth-notes', 'music.youtube.com', '', { title: 'Music' }), SITE('Gmail', 'mail', 'mail.google.com', 'email'), SITE('Outlook', 'mail-open', 'outlook.live.com', 'email'), SITE('Google Calendar', 'calendar-days', 'calendar.google.com', '', { title: 'Calendar' }), SITE('Google Drive', 'hard-drive', 'drive.google.com', 'files', { title: 'Drive' }), SITE('Google Docs', 'file-text', 'docs.google.com', 'writing', { title: 'Docs' }), SITE('Google Maps', 'map', 'maps.google.com', 'route', { title: 'Maps' }), SITE('Translate', 'languages', 'translate.google.com', 'language'),
    SITE('GitHub', 'git-branch', 'github.com', 'code'), SITE('Reddit', 'message-circle', 'www.reddit.com'), SITE('Twitch', 'tv', 'www.twitch.tv', 'stream', { color: FX.violet }), SITE('Netflix', 'film', 'www.netflix.com', 'video movie series', { color: FX.red }), SITE('Wikipedia', 'book-open', 'www.wikipedia.org', 'encyclopedia'), SITE('Amazon', 'shopping-cart', 'www.amazon.com', 'shop buy'), SITE('Claude', 'sparkles', 'claude.ai', 'assistant chat'), SITE('ChatGPT', 'bot', 'chatgpt.com', 'assistant chat'), SITE('WhatsApp', 'message-circle-more', 'web.whatsapp.com', 'chat message', { color: FX.green }), SITE('News', 'newspaper', 'news.google.com', 'headlines'), SITE('Speed test', 'gauge', 'fast.com', 'internet'),
  ]],
  ['Editing', FX.violet, [
    ['Keyboard shortcut', 'hotkey combo custom', T('Shortcut', 'keyboard', { type: 'hotkey', mods: 0, keys: [] })], KEYS('Copy', 'copy', TC, 'KeyC'), KEYS('Paste', 'clipboard-paste', TC, 'KeyV'), KEYS('Cut', 'scissors', TC, 'KeyX'), KEYS('Undo', 'undo-2', TC, 'KeyZ'), ['Redo', '', T('Redo', 'redo-2', IS_MAC ? hot(10, 'KeyZ') : hot(1, 'KeyY'))],
    KEYS('Paste without formatting', 'clipboard-type', CS, 'KeyV', 'plain text', { title: 'Plain' }), KEYS('Select all', 'square-dashed', TC, 'KeyA', '', { title: 'All' }), KEYS('Find', 'search', TC, 'KeyF'), KEYS('Replace', 'replace', TC, 'KeyH'), KEYS('Save', 'save', TC, 'KeyS'), KEYS('Save as', 'save-all', CS, 'KeyS'), KEYS('Print', 'printer', TC, 'KeyP'), KEYS('New', 'file-plus', TC, 'KeyN', 'document file'), KEYS('Open file', 'folder-open', TC, 'KeyO', 'document'),
    KEYS('Underline', 'underline', TC, 'KeyU', 'text'), KEYS('Italic', 'italic', TC, 'KeyI', 'text'), KEYS('Insert link', 'link', TC, 'KeyK', 'text', { title: 'Link' }), KEYS('Enter', 'corner-down-left', 0, 'Enter'), KEYS('Escape', 'circle-x', 0, 'Escape', 'cancel'), KEYS('Delete', 'trash', 0, 'Delete'), IS_WIN && KEYS('Clipboard history', 'clipboard-list', WINKEY, 'KeyV', 'paste', { title: 'Clipboard' }),
    ['Type a text', 'snippet phrase write', T('Text', 'type', { type: 'text', text: '' })], ['Type an email address', 'snippet', T('Email', 'at-sign', { type: 'text', text: '' })], ['Type an answer', 'reply snippet canned', T('Reply', 'message-square-reply', { type: 'text', text: '' })],
  ]],
  ['Browser', FX.teal, [
    ['Back', 'browser page', T('Back', 'arrow-left', IS_MAC ? hot(8, 'BracketLeft') : hot(ALT, 'ArrowLeft'))], ['Forward', 'browser page', T('Forward', 'arrow-right', IS_MAC ? hot(8, 'BracketRight') : hot(ALT, 'ArrowRight'))], KEYS('Reload', 'refresh-cw', TC, 'KeyR', 'refresh'), KEYS('New tab', 'plus', TC, 'KeyT'), KEYS('Close tab', 'x', TC, 'KeyW'), KEYS('Reopen tab', 'rotate-ccw', CS, 'KeyT', '', { title: 'Reopen' }), KEYS('Next tab', 'chevron-right', 1, 'Tab'), KEYS('Previous tab', 'chevron-left', 1 | SHIFT, 'Tab', '', { title: 'Prev tab' }),
    KEYS('Private window', 'hat-glasses', CS, 'KeyN', 'incognito', { title: 'Private' }), KEYS('Bookmark', 'star', TC, 'KeyD', 'favorite'), KEYS('Bigger', 'zoom-in', TC, 'Equal', 'zoom'), KEYS('Smaller', 'zoom-out', TC, 'Minus', 'zoom'), ['Full screen', '', T('Full', 'maximize', IS_MAC ? hot(9, 'KeyF') : hot(0, 'F11'))], KEYS('Address bar', 'text-cursor-input', TC, 'KeyL', 'url', { title: 'Address' }), KEYS('Page top', 'arrow-up-to-line', IS_MAC ? 8 : 0, IS_MAC ? 'ArrowUp' : 'Home', 'scroll', { title: 'Top' }),
  ]],
  ['Windows and computer', FX.orange, [
    WIN_OP('Lock the computer', 'lock', 'lock', '', { title: 'Lock' }), WIN_OP('Sleep', 'moon', 'sleep', 'standby'), WIN_OP('Shut down', 'power', 'shutdown', 'off', { color: FX.red }), WIN_OP('Restart', 'rotate-cw', 'restart', 'reboot'), WIN_OP('Screenshot', 'crop', 'screenshot', 'snip capture'), WIN_OP('Show the desktop', 'monitor', 'desktop', '', { title: 'Desktop' }), WIN_OP('All windows', 'layout-grid', 'overview', 'task view', { title: 'Windows' }), WIN_OP('Last window', 'arrow-left-right', 'switch', 'alt tab', { title: 'Switch' }),
    WIN_OP('Minimize', 'minimize-2', 'minimize', 'window'), WIN_OP('Maximize', 'maximize-2', 'maximize', 'window full'), WIN_OP('Close window', 'x', 'close', '', { title: 'Close' }), IS_WIN && WIN_OP('Keep on top', 'pin', 'top', 'window always', { title: 'On top', on: 'On top' }), !IS_MAC && WIN_OP('Left half', 'panel-left', 'left', 'window snap', { title: 'Left' }), !IS_MAC && WIN_OP('Right half', 'panel-right', 'right', 'window snap', { title: 'Right' }), !IS_MAC && WIN_OP('Next screen', 'monitor-up', 'monitor', 'window move', { title: 'Screen' }),
    IS_WIN && KEYS('New desktop', 'copy-plus', WINKEY | 1, 'KeyD', 'virtual', { title: 'New desk' }), IS_WIN && KEYS('Next desktop', 'arrow-right-to-line', WINKEY | 1, 'ArrowRight', 'virtual', { title: 'Desk +' }), IS_WIN && KEYS('Previous desktop', 'arrow-left-to-line', WINKEY | 1, 'ArrowLeft', 'virtual', { title: 'Desk -' }), IS_WIN && KEYS('Emoji', 'party-popper', WINKEY, 'Period', 'smile symbols'), IS_WIN && ['Mouse click', 'left button', T('Click', 'mouse-pointer-click', { type: 'click', button: 'left', double: false })],
  ]],
  ['Time', FX.amber, [
    ['Focus timer', 'pomodoro work break', FOCUS_KEY], ['Stopwatch', 'lap time', T('', '', { type: 'stopwatch' }, { hold: { type: 'reset' } })],
    ['Timer', 'countdown alarm egg tea minutes', T('', '', { type: 'timer', seconds: 600 })],
  ]],
  ['Gaming', FX.pink, [
    IS_WIN && KEYS('Save a clip', 'clapperboard', WINKEY | ALT, 'KeyG', 'xbox game bar record', { title: 'Clip' }), IS_WIN && KEYS('Record the game', 'circle-dot', WINKEY | ALT, 'KeyR', 'xbox game bar', { title: 'Record' }), IS_WIN && KEYS('Game Bar', 'gamepad-2', WINKEY, 'KeyG', 'xbox'), IS_WIN && KEYS('HDR on or off', 'sun', WINKEY | ALT, 'KeyB', 'display', { title: 'HDR' }),
    ['Push to talk', 'voice hold key', T('Talk', 'mic', { type: 'hotkey', mods: 0, keys: [] })], ['Roll the dice', 'random chance', T('Dice', 'dices', { type: 'random', steps: [1, 2, 3, 4, 5, 6].map((n) => ({ type: 'text', text: String(n) })) })], KEYS('Quick save', 'save', 0, 'F5'), KEYS('Quick load', 'folder-open', 0, 'F9'),
  ]],
  ['Video editing', FX.pink, [
    KEYS('Play the timeline', 'play', 0, 'Space', 'premiere resolve', { title: 'Play' }), KEYS('Cut here', 'scissors', TC, 'KeyK', 'premiere split'), KEYS('Mark in', 'log-in', 0, 'KeyI', 'premiere resolve'), KEYS('Mark out', 'log-out', 0, 'KeyO', 'premiere resolve'), KEYS('Marker', 'map-pin', 0, 'KeyM', 'premiere resolve'), KEYS('Export video', 'share', TC, 'KeyM', 'premiere', { title: 'Export' }),
  ]],
  ['Music production', FX.violet, [
    ...[[94, 'play', 'start'], [93, 'square', ''], [95, 'circle-dot', 'arm'], [91, 'rewind', 'back'], [92, 'fast-forward', ''], [86, 'repeat', 'cycle'], [89, 'timer', 'click'], [84, 'map-pin', 'cue'], [48, 'chevron-left', 'channel'], [49, 'chevron-right', 'channel'], [46, 'chevrons-left', 'bank'], [47, 'chevrons-right', 'bank'], [80, 'save', ''], [81, 'undo-2', ''],
      [16, 'volume-x', ''], [8, 'headphones', ''], [0, 'mic', 'record'], [24, 'mouse-pointer-click', '']].map(([n, icon, w]) => {
      const name = MACKIE.find((m) => m[0] === n)[1];
      return [`${name} (MIDI)`, `ableton live fl studio logic cubase reaper premiere audition mackie daw ${w}`, T(name.replace('Fast forward', 'Forward').replace(/(Previous|Next) 8 tracks/, '$1 8').replace(/(Previous|Next) track/, '$1'), icon, mackie(n), { ...(n === 95 ? { color: FX.red } : {}), ...([94, 95, 86, 89, 16, 8, 0].includes(n) ? { on: name.replace(/ track.*/, ''), onBg: n === 95 || n === 0 || n === 16 ? '#b3261e' : '#14603c' } : {}) })];
    }),
    ['MIDI note', 'drum pad sample clip launch ableton fl studio', T('Pad', 'drum', { type: 'midi', port: '', kind: 'note', channel: 1, number: 60, value: 127, step: 0 })], ['MIDI switch', 'control cc effect learn toggle', T('Effect', 'audio-waveform', { type: 'midi', port: '', kind: 'control', channel: 1, number: 20, value: 127, mode: 'toggle', step: 0 }, { on: 'Effect' })], ['MIDI program', 'sound patch change', T('Sound', 'keyboard-music', { type: 'midi', port: '', kind: 'program', channel: 1, number: 0, value: 0, step: 0 })],
    KEYS('FL Studio pattern or song', 'list-music', 0, 'KeyL', 'mode', { title: 'Pat/Song' }), KEYS('FL Studio playlist', 'layout-list', 0, 'F5', '', { title: 'Playlist' }), KEYS('FL Studio piano roll', 'piano', 0, 'F7', '', { title: 'Piano roll' }), KEYS('FL Studio mixer', 'sliders-vertical', 0, 'F9', '', { title: 'Mixer' }),
    KEYS('Ableton session or arrangement', 'arrow-left-right', 0, 'Tab', 'live view', { title: 'View' }), KEYS('Ableton new MIDI track', 'plus', CS, 'KeyT', 'live', { title: 'MIDI track' }), KEYS('Ableton new audio track', 'plus', TC, 'KeyT', 'live', { title: 'Audio track' }), KEYS('Ableton export', 'share', CS, 'KeyR', 'live render', { title: 'Export' }),
  ]],
  ['Lighting and shows', FX.amber, [
    ['OSC message', 'light console show network', T('OSC', 'radio-tower', { type: 'osc', host: '', port: 8000, address: '', args: '', step: 0 })],
    OSC('Eos: Go', 'play', 8000, '/eos/key/go_0', '1.0', 'etc ion element next cue', { title: 'Go', color: FX.green, up: '0.0' }), OSC('Eos: Stop / Back', 'square', 8000, '/eos/key/stop', '1.0', 'etc ion element', { title: 'Stop', color: FX.red, up: '0.0' }), OSC('Eos: a cue', 'lightbulb', 8000, '/eos/cue/1/1/fire', '', 'etc ion element list', { title: 'Cue 1' }), OSC('Eos: a macro', 'list-checks', 8000, '/eos/macro/1/fire', '', 'etc ion element', { title: 'Macro 1' }),
    OSC('grandMA3: Go', 'play', 8000, '/cmd', '"Go+ Sequence 1"', 'ma lighting cue', { title: 'Go', color: FX.green }), OSC('grandMA3: Back', 'skip-back', 8000, '/cmd', '"Go- Sequence 1"', 'ma lighting cue', { title: 'Go back' }), OSC('grandMA3: Off', 'lightbulb-off', 8000, '/cmd', '"Off Sequence 1"', 'ma lighting release', { title: 'Off', color: FX.red }), OSC('grandMA3: a command', 'terminal', 8000, '/cmd', '"Go+ Macro 1"', 'ma lighting macro', { title: 'Command' }),
    OSC('QLab: Go', 'play', 53000, '/go', '', 'sound show cue', { title: 'Go', color: FX.green }), OSC('QLab: Panic', 'octagon-x', 53000, '/panic', '', 'sound show stop all', { title: 'Panic', color: FX.red }), OSC('QLab: Pause', 'pause', 53000, '/pause', '', 'sound show', { title: 'Pause' }), OSC('QLab: Resume', 'step-forward', 53000, '/resume', '', 'sound show', { title: 'Resume' }), OSC('QLab: next cue', 'chevron-down', 53000, '/playhead/next', '', 'sound show', { title: 'Next' }), OSC('QLab: previous cue', 'chevron-up', 53000, '/playhead/previous', '', 'sound show', { title: 'Previous' }), OSC('QLab: start a cue', 'circle-play', 53000, '/cue/1/start', '', 'sound show', { title: 'Cue 1' }),
    OSC('Resolume: a column', 'columns-3', 7000, '/composition/columns/1/connect', '1', 'video vj', { title: 'Column 1' }), OSC('REAPER: Play', 'play', 8000, '/play', '1.0', 'daw', { title: 'Play' }), OSC('REAPER: Stop', 'square', 8000, '/stop', '1.0', 'daw', { title: 'Stop' }), OSC('REAPER: Record', 'circle-dot', 8000, '/record', '1.0', 'daw', { title: 'Record', color: FX.red }),
  ]],
  ['Adobe', FX.blue, [
    KEYS('Photoshop: brush', 'brush', 0, 'KeyB', 'paint', { title: 'Brush' }), KEYS('Photoshop: eraser', 'eraser', 0, 'KeyE', '', { title: 'Eraser' }), KEYS('Photoshop: move', 'move', 0, 'KeyV', 'tool', { title: 'Move' }), KEYS('Photoshop: pick a color', 'pipette', 0, 'KeyI', 'eyedropper', { title: 'Color' }), KEYS('Photoshop: brush bigger', 'circle-plus', 0, 'BracketRight', 'size', { title: 'Bigger' }), KEYS('Photoshop: brush smaller', 'circle-minus', 0, 'BracketLeft', 'size', { title: 'Smaller' }), KEYS('Photoshop: free transform', 'scaling', TC, 'KeyT', 'resize', { title: 'Transform' }), KEYS('Photoshop: new layer', 'layers-plus', CS, 'KeyN', '', { title: 'Layer' }), KEYS('Photoshop: deselect', 'square-dashed', TC, 'KeyD', 'selection', { title: 'Deselect' }), KEYS('Photoshop: invert', 'contrast', TC, 'KeyI', 'negative', { title: 'Invert' }),
    KEYS('Premiere: cut here', 'scissors', TC, 'KeyK', 'split razor', { title: 'Cut' }), KEYS('Premiere: mark in', 'log-in', 0, 'KeyI', '', { title: 'In' }), KEYS('Premiere: mark out', 'log-out', 0, 'KeyO', '', { title: 'Out' }), KEYS('Premiere: marker', 'map-pin', 0, 'KeyM', '', { title: 'Marker' }), KEYS('Premiere: ripple delete', 'trash', SHIFT, 'Delete', 'remove gap', { title: 'Ripple' }), KEYS('Premiere: export', 'share', TC, 'KeyM', 'render', { title: 'Export' }),
    KEYS('After Effects: preview', 'play', 0, 'Space', 'play', { title: 'Preview' }), KEYS('After Effects: position', 'move', 0, 'KeyP', 'property', { title: 'Position' }), KEYS('After Effects: scale', 'scaling', 0, 'KeyS', 'property', { title: 'Scale' }), KEYS('After Effects: rotation', 'rotate-cw', 0, 'KeyR', 'property', { title: 'Rotation' }), KEYS('After Effects: opacity', 'blend', 0, 'KeyT', 'property', { title: 'Opacity' }), KEYS('After Effects: key frames', 'diamond', 0, 'KeyU', 'show', { title: 'Keys' }), KEYS('After Effects: easy ease', 'spline', 0, 'F9', 'key frames', { title: 'Ease' }),
    KEYS('Illustrator: pen', 'pen-tool', 0, 'KeyP', 'draw', { title: 'Pen' }), KEYS('Illustrator: select', 'mouse-pointer', 0, 'KeyV', '', { title: 'Select' }), KEYS('Illustrator: group', 'group', TC, 'KeyG', '', { title: 'Group' }), KEYS('Lightroom: develop', 'sliders-horizontal', 0, 'KeyD', 'edit photo', { title: 'Develop' }), KEYS('Lightroom: library', 'layout-grid', 0, 'KeyG', 'grid', { title: 'Grid' }), KEYS('Lightroom: pick', 'flag', 0, 'KeyP', 'flag photo', { title: 'Pick' }), KEYS('Lightroom: reject', 'flag-off', 0, 'KeyX', 'photo', { title: 'Reject', color: FX.red }), KEYS('Audition: record', 'circle-dot', SHIFT, 'Space', 'sound', { title: 'Record', color: FX.red }),
  ]],
  ['Programming', FX.green, [
    KEYS('Run', 'play', 0, 'F5', 'debug start'), KEYS('Stop running', 'square', SHIFT, 'F5', 'debug', { title: 'Stop' }), KEYS('Breakpoint', 'circle-dot', 0, 'F9', 'debug', { title: 'Break' }), KEYS('Step over', 'step-forward', 0, 'F10', 'debug'), KEYS('Step into', 'corner-right-down', 0, 'F11', 'debug'), KEYS('Go to definition', 'locate', 0, 'F12', 'code', { title: 'Define' }), KEYS('Commands', 'square-terminal', CS, 'KeyP', 'vs code palette'), KEYS('Comment', 'message-square-code', TC, 'Slash', 'code'), KEYS('Rename', 'pencil', 0, 'F2', 'code'), KEYS('Find in files', 'file-search', CS, 'KeyF', 'search code', { title: 'Search' }),
  ]],
  ['Several actions', FX.amber, [
    ['Several steps', 'multi action macro sequence', T('Steps', 'list-checks', { type: 'multi', steps: [] })], ['Switch between two actions', 'alternate toggle', T('Switch', 'repeat', { type: 'cycle', steps: [NONE, NONE] })], ['A random action', 'chance', T('Random', 'shuffle', { type: 'random', steps: [NONE, NONE] })],
    ['Hold until the countdown ends', 'safe confirm delay long press guard hold ring cancel', T('Hold', 'timer', NONE, { more: { wait: 3 } })], ['Runs after a countdown', 'delay delayed later wait seconds', T('Later', 'hourglass', NONE, { more: { wait: 10, wait_free: true } })],
    ['Press, hold, double, triple', 'multi action multiaction several different long tap gesture', T('Multi', 'layers-2', NONE, { more: { hold: { type: 'none' } } })],
    IS_WIN && ['Mouse recording', 'macro record replay repeat loop auto clicker autoclick', T('Mouse', 'mouse-pointer-click', { type: 'mouse', id: '', times: 1, speed: 100, ms: 0, clicks: 0 })],
  ]],
  ['Mac Deck', FX.blue, [
    { name: 'New folder of buttons', words: 'folder page group sub', t: T('Folder', 'folder', NONE, { color: '#ffc95c' }), run: (i) => makeFolder(i) }, ['Go to a page', 'folder open', T('Page', 'folder', { type: 'page', target: '' })], ['Next page', '', T('Next', 'chevron-right', { type: 'page', target: 'next' })], ['Previous page', '', T('Previous', 'chevron-left', { type: 'page', target: 'prev' })], ['Page before', 'back return', T('Back', 'corner-up-left', { type: 'page', target: 'back' })], ['Switch profile', 'profile set of pages next', T('Profile', 'layers', { type: 'page', target: 'profile-next' })], ['First page', 'home', T('Home', 'house', { type: 'page', target: 'home' })],
    ['Deck brighter', 'brightness light', T('Brighter', 'sun', { type: 'deck', op: 'brighter', level: 10 }, { more: { repeat: true } })], ['Deck dimmer', 'brightness dark', T('Dimmer', 'sun-dim', { type: 'deck', op: 'dimmer', level: 10 }, { more: { repeat: true } })], ['Deck off', 'sleep screen dark', T('Deck off', 'moon-star', { type: 'deck', op: 'sleep', level: 0 })],
  ]],
].map(([group, color, list]) => ({ group, color, list: list.filter(Boolean).map((x) => (Array.isArray(x) ? { name: x[0], words: x[1], t: x[2] } : x)).map((x) => ({ ...x, id: `${group}/${x.name}`, group, t: { ...(color ? { color } : {}), ...x.t } })) }));
const ALL_PRESETS = PRESETS.flatMap((g) => g.list);

// Whether a key is still as its premade button was. Filling in what that left open does not make it a custom one.
function isPreset(key, p) {
  const t = p.t, a = key.action || NONE, b = t.action || NONE;
  const same = (x, y) => Object.keys(y).every((f) => {
    if (f === 'name' && x.type === 'obs') return true;
    if (y[f] === '' || (Array.isArray(y[f]) && !y[f].length) || (f === 'mods' && !(y.keys || [0]).length)) return true;
    if (f === 'steps' || (f === 'host' && y.type === 'osc') || (f === 'port' && y.type === 'osc') || (f === 'seconds' && y.type === 'timer')) return true;
    return canon(x[f]) === canon(y[f]);
  });
  const icon = key.design && key.design.layers.length === 1 ? key.design.layers[0].icon : key.icon || '', color = key.design ? (key.design.layers[0] || {}).color : key.icon_color;
  return a.type === b.type && same(a, b) && [t.title || '', tr(t.title || '')].includes(key.title) && icon === (t.icon || '') && (!icon || color === (t.color || '#ffffff')) && (!key.image || !!icon) && (key.live || '') === (t.live || '')
    && key.bg === (t.bg || '#000000') && key.title_size === 26 && key.title_color === '#ffffff' && !key.title_font && !key.title_style && (key.design ? (movesOf(key.design.layers[0])[0] || {}).fx || '' : '') === (t.fx || '');
}
async function presetKey(p) {
  if (p.blank) return blankKey();
  const key = p.key ? clone(p.key) : await keyFrom(p.t);
  delete key.pinned;
  if (p.id) key.made_from = p.id;
  return key;
}
async function usePreset(i, p) {
  if (p.run) { if (!held || canon(held.before) !== canon(page().keys[i])) cancelEdit(); return p.run(i); }
  const was = page().keys[i], key = await presetKey(p);
  if (was.pinned) key.pinned = true;
  page().keys[i] = key;
  editOn = false;
  changed();
  renderInspector();
  const need = $('#inspector .need');
  if (need) { need.scrollIntoView({ block: 'center' }); need.focus(); }
}

function presetName(key) {
  const p = key.made_from && ALL_PRESETS.find((x) => x.id === key.made_from);
  return p ? (isPreset(key, p) ? p.name : `Custom, from "${p.name}"`) : isEmpty(key) ? 'Choose a premade button…' : 'Custom';
}

// The top of a key's settings: which button it is, and the way to the others.
function presetHead(box, key, i) {
  const b = el('button', 'ghost picktype preset');
  if (isEmpty(key)) b.classList.add('first');
  b.append(el('span', '', presetName(key)), el('small', '', isEmpty(key) ? `${ALL_PRESETS.length} to choose from` : 'Change…'));
  b.title = 'Premade buttons, live information and your own buttons';
  b.onclick = () => choosePreset(i);
  box.append(b);
}

let presetGroup = '';
// The list of premade buttons with its search and groups. `pick` gets the chosen one; `i` is the key it is for, if
// there is one; `leave` makes room before another window opens.
function presetBrowser({ i, pick, leave, shelf }) {
  const find = el('input'), groups = el(shelf ? 'select' : 'div', 'groups'), list = el('div', 'buttons');
  const mine = () => (config.buttons || []).map((b) => ({ own: b, name: b.name, words: 'own mine', group: 'My buttons', key: b.key }));
  Object.assign(find, { type: 'search', placeholder: 'Search, for example record, weather, mute, youtube', spellcheck: false });
  const tile = (p) => {
    const b = el('button', 'offer'), t = p.t;
    if (p.key) b.append(keyView(p.key, 72, liveSample(p.key)));
    else {
      const k = el('div', 'pk'), f = t && t.icon && icons.find((n) => n[0] === t.icon);
      if (f) k.innerHTML = iconSvg(f[2], t.color || '#ffffff', 34);   // our own bundled file
      else if (t && t.live === 'clock') k.innerHTML = clockFace(10, 10, 66);
      else if (t) k.append(el('span', 'sample', LIVE_SAMPLE[t.live] || { time24: '17:32', time12: '5:32 PM', date: 'Wed\n16', volume: '62%', dial1: '◎', dial2: '◎' }[t.live] || { focus: '25:00', stopwatch: '0:00', timer: t.title || clockLength((t.action || {}).seconds || 0) }[(t.action || {}).type] || t.title || ''));
      if (f && t.title) k.append(el('em', '', t.title));
      b.append(k);
    }
    b.append(el('small', '', p.name));
    if (t && t.live) b.append(el('i', 'badge', 'live'));
    b.title = p.name;
    b.onclick = () => pick(p);
    b.preset = p;
    if (p.own) {
      const d = el('span', 'gone', '✕');
      d.title = 'Take it out of this list';
      d.onclick = (e) => { e.stopPropagation(); if (confirm(`Take "${p.name}" out of your own buttons? Keys made from it stay.`)) { config.buttons = config.buttons.filter((o) => o !== p.own); changed({ grid: false }); draw(); } };
      b.append(d);
      const s = el('span', 'gone share', '↗');
      s.title = 'Save this button as a file, to share it';
      s.onclick = (e) => { e.stopPropagation(); exportButtons([p.name]); };
      b.append(s);
    }
    return b;
  };
  const draw = () => {
    const text = find.value.trim(), names = ['', 'My buttons', ...PRESETS.map((g) => g.group)];
    if (!names.includes(presetGroup)) presetGroup = '';
    if (shelf) {
      groups.replaceChildren(...names.map((g) => option(g, g || 'All')));
      groups.value = presetGroup;
      groups.onchange = () => { presetGroup = groups.value; find.value = ''; draw(); };
    } else groups.replaceChildren(...names.map((g) => {
      const b = el('button', 'ghost' + (!text && g === presetGroup ? ' on' : ''), g || 'All');
      b.onclick = () => { presetGroup = g; find.value = ''; draw(); };
      return b;
    }));
    list.replaceChildren();
    list.scrollTop = 0;
    if (text) {
      const hits = search(text, [...mine(), ...ALL_PRESETS], (p) => [tr(p.name), `${p.name} ${p.words} ${p.group} ${tr(p.group)} ${(p.t && p.t.title) || ''}`]);
      list.append(...hits.slice(0, 80).map(tile));
      if (!hits.length) list.append(el('p', 'hint wide', 'Nothing fits. Start from a blank button, and choose what it does under "When pressed".'));
      return;
    }
    const blank = tile({ blank: true, name: 'Blank', t: { title: '+' } });
    if (!presetGroup) list.append(blank);
    if (presetGroup === 'My buttons') {
      const bar = el('div', 'row wide'), all = config.buttons || [];
      const add = (t, f) => { const b = el('button', 'ghost', t); b.onclick = f; bar.append(b); };
      if (i !== undefined && !isEmpty(page().keys[i])) add('Save this key as a button…', () => { leave(); keepButton(i); });
      add('Import buttons…', async () => { const path = await invoke('pick_file', { images: false, pages: true }); if (path) { leave(); await importFile(path).catch((x) => toast(String(x), true)); } });
      if (all.length) add('Export all…', () => exportButtons(all.map((b) => b.name)));
      list.append(el('h3', 'wide', 'My buttons'), bar, el('p', 'hint wide', all.length ? 'A file holds the texts, addresses and plugin settings of its buttons. Look for passwords in them before you share it.' : 'Set up a key as you like it, then press "Save as my own button" below its settings. It waits here for every other key, and you can share it as a file.'), ...mine().map(tile));
      return;
    }
    for (const g of [{ group: 'My buttons', list: mine() }, ...PRESETS]) if (g.list.length && (!presetGroup || g.group === presetGroup)) list.append(el('h3', 'wide', g.group), ...g.list.map(tile));
  };
  find.oninput = draw;
  find.onkeydown = (e) => { const b = list.querySelector('button.offer'); if (e.key === 'Enter' && find.value.trim() && b) b.click(); };
  draw();
  return { find, groups, list, draw };
}

async function choosePreset(i) {
  await loadIcons();
  const [card, close] = dialog('presets'), foot = el('div', 'foot'), x = el('button', 'ghost', 'Cancel');
  const { find, groups, list } = presetBrowser({ i, leave: close, pick: (p) => { close(); usePreset(i, p); } });
  x.onclick = close;
  foot.append(el('p', 'hint', 'You can change everything afterwards.'), el('span', 'spacer'), x);
  const cols = el('div', 'cols');
  cols.append(groups, list);
  card.append(el('h1', '', `A button for key ${keyNo(i)}`), find, cols, foot);
  find.focus();
}

// ---------------- the same list beside the keys, to drag buttons from ----------------
let shelf = null;
async function openShelf() {
  await loadIcons();
  const box = $('#shelf'), x = el('button', 'ghost icon', '✕'), h = el('h2', '', 'Buttons');
  shelf = presetBrowser({ shelf: true, leave: () => {}, pick: (p) => {
    // clicked instead of dragged: the first free key
    const free = spots().find((n) => isEmpty(page().keys[n]));
    if (free === undefined) toast('This page has no empty key. Drag the button onto the key it should replace', true); else dropPreset(p, free);
  } });
  x.title = 'Close';
  x.onclick = closeShelf;
  h.append(x);
  box.replaceChildren(h, el('p', 'hint', 'Drag a button onto a key, or click it to use the next empty key. Click a key to change its settings.'), shelf.find, shelf.groups, shelf.list);
  box.hidden = false;
  $('#buttonsBtn').classList.add('on');
  shelf.find.focus();
}
function closeShelf() {
  shelf = null;
  $('#shelf').hidden = true;
  $('#shelf').replaceChildren();
  $('#buttonsBtn').classList.remove('on');
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#buttonsBtn')) return shelf ? closeShelf() : openShelf();
});
// Choosing a key, a dial or the settings needs the place of the list. Early, because the click draws the keys anew.
document.addEventListener('click', (e) => { if (shelf && e.target.closest('#grid .key, .dial, #settingsBtn')) closeShelf(); }, true);
document.addEventListener('keydown', (e) => { if (shelf && e.key === 'Escape' && e.target.closest('#shelf')) closeShelf(); });

/** Puts a button on a key of the page in the window, at once. Undo takes it back. */
async function dropPreset(p, i) {
  const to = page();
  if (to.keys[i].pinned) return toast('A key that shows on every page stays in its place. Right-click it to change that', true);
  const key = p.run ? null : await presetKey(p);
  letGo();
  editOn = false;
  sel = { kind: 'key', index: i };
  if (p.run) { closeShelf(); return p.run(i); }
  to.keys[i] = key;
  changed();
  renderAll();
}



// ---------------- helpers for whole keys. They take effect at once, undo takes them back ----------------
function putKey(i, key) {
  letGo();
  const was = page().keys[i].pinned;
  if (was) unpin(i);
  page().keys[i] = key;
  letGo();
  changed();
  renderInspector();
}
const pasteKey = (i) => putKey(i, { ...clone(clip), pinned: undefined });
const clearKey = (i) => putKey(i, blankKey());

async function exportButtons(names) {
  try { await save(); if (await invoke('export_buttons', { names })) toast('Buttons exported'); } catch (e) { toast(String(e), true); }
}

// What the keys of a file can do, said before it is imported.
const CAN = {
  command: 'Runs a command', open: 'Opens', plugin: 'Uses the plugin', close: 'Closes the program', power: 'Computer', mouse: 'Moves and clicks the mouse', text: 'Types the text',
  keys: 'Presses shortcuts with the Windows or Command key', web: 'Sends a web request to', osc: 'Sends OSC to', sound: 'Plays the sound', reads: 'Reads this address by itself while it shows',
};
function askImport(c) {
  return new Promise((done) => {
    let yes = false;
    const [card, close] = dialog('ask', () => done(yes)), foot = el('div', 'foot'), no = el('button', 'ghost', 'Cancel'), ok = el('button', '', 'Import');
    card.append(el('h1', '', c.buttons ? `Import ${c.count} button${c.count === 1 ? '' : 's'}?` : `Import ${c.count} page${c.count === 1 ? '' : 's'}?`), own(el('p', 'hint', c.names.slice(0, 12).join(', ') + (c.names.length > 12 ? ' …' : ''))));
    if (c.can.length) {
      card.append(el('label', '', 'When you press them, they can do this on your computer:'));
      const l = el('div', 'cando');
      for (const [k, what] of c.can) { const r = el('div', k === 'command' ? 'bad' : ''); r.append(el('b', '', CAN[k] || k), own(el('span', '', what))); l.append(r); }
      card.append(l, el('p', 'hint', 'Only import it if you know who made it and nothing here surprises you.'));
    }
    no.onclick = close;
    ok.onclick = () => { yes = true; close(); };
    foot.append(el('span', 'spacer'), no, ok);
    card.append(foot);
    no.focus();
  });
}
async function importFile(path) {
  const c = await invoke('look_at_file', { path });
  if (!(await askImport(c))) return;
  if (!c.buttons) return importPages(path);
  if (!(await ask())) return;
  await save();
  config.buttons = (await invoke('import_buttons', { path })).buttons;
  lastSaved = '';
  changed({ grid: false });
  if (shelf) shelf.draw();
  toast(`Added ${c.count} button${c.count === 1 ? '' : 's'}. They are in the list of premade buttons, under My buttons`);
}

function keepButton(i) {
  const key = clone(page().keys[i]), [card, close] = dialog('ask'), name = el('input'), foot = el('div', 'foot'), no = el('button', 'ghost', 'Cancel'), ok = el('button', '', 'Keep');
  delete key.pinned;
  name.value = key.title.replace(/\s+/g, ' ').trim() || summary(key.action) || 'My button';
  name.maxLength = 40;
  no.onclick = close;
  ok.onclick = () => {
    const n = name.value.trim() || 'My button';
    config.buttons = [...(config.buttons || []).filter((b) => b.name !== n), { name: n, key }];
    close();
    changed({ grid: false });
    toast(`"${n}" is now in the list of premade buttons, under My buttons`);
  };
  name.onkeydown = (e) => { if (e.key === 'Enter') ok.click(); };
  foot.append(el('span', 'spacer'), no, ok);
  card.append(el('h1', '', 'Keep this button'), el('p', 'hint', 'With its picture, actions and settings, to use it again on any page.'), name, foot);
  name.select();
}

// Gives other keys the look of this one, without changing what they show or do.
function spreadStyle(i) {
  const from = clone(page().keys[i]), [card, close] = dialog('ask'), foot = el('div', 'foot'), no = el('button', 'ghost', 'Cancel'), ok = el('button', '', 'Use it');
  const want = { bg: true, title: true, icon: true }, color = from.icon ? from.icon_color : simpleDesign(from.design) ? from.design.layers[0].color : '';
  let all = false;
  card.append(el('h1', '', `Use the style of key ${keyNo(i)}`), check('Background color', true, (v) => { want.bg = v; }), check('Title: font, size, color and place', true, (v) => { want.title = v; }));
  if (color) card.append(check('Color of the icons', true, (v) => { want.icon = v; }));
  card.append(el('label', '', 'On'), seg([[false, 'All keys of this page'], [true, 'All pages of this profile']], false, (v) => { all = v; }));
  no.onclick = close;
  ok.onclick = async () => {
    ok.disabled = true;
    letGo();
    let n = 0;
    for (const p of all ? sameProfile(page()) : [page()]) for (const k of p.keys) {
      if (isEmpty(k)) continue;
      if (want.bg) k.bg = from.bg;
      if (want.title) for (const f of ['title_color', 'title_size', 'title_pos', 'title_font', 'title_style']) setField(k, f, from[f]);
      if (want.icon && color) { if (k.icon) k.icon_color = color; else if (simpleDesign(k.design)) { k.design.layers[0].color = color; delete k.design.room; } }
      await makeOverlay(k);
      n++;
    }
    close();
    letGo();
    changed();
    renderAll();
    toast(`${n} keys have this style now. Ctrl+Z takes it back.`);
  };
  foot.append(el('span', 'spacer'), no, ok);
  card.append(foot);
}

// Ctrl+C, Ctrl+V and Delete for the chosen key.
window.addEventListener('keydown', (e) => {
  const t = document.activeElement;
  if (e.defaultPrevented || sel.kind !== 'key' || guide.open || !$('#picker').hidden || (t && ['INPUT', 'TEXTAREA', 'SELECT', 'IFRAME'].includes(t.tagName)) || (t && t.classList.contains('rec'))) return;
  const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey, k = e.key.toLowerCase(), i = sel.index;
  if (ctrl && k === 'c' && !String(getSelection())) { clip = clone(page().keys[i]); toast('Key copied'); }
  else if (ctrl && k === 'v' && clip) guarded(() => pasteKey(i));
  else if (k === 'delete' && !e.ctrlKey && !isEmpty(page().keys[i])) guarded(() => { clearKey(i); toast('Key cleared. Ctrl+Z brings it back.'); });
  else return;
  e.preventDefault();
});
