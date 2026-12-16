// Premade buttons, in the short form of templates.js. More fields than there:
// color (icon), bg, words (for the search), fx (movement), onFx (movement while it is on), live_opt.
const APP = (name, icon, win, mac, words, more) => [name, words, T(name, icon, prog(win, `/Applications/${mac}.app`), more)];
const SITE = (name, icon, url, words, more) => [name, words || '', T(name, icon, web('https://' + url), more)];
const KEYS = (name, icon, mods, key, words, more) => [name, words || '', T(name, icon, hot(mods, key), more)];
const WIN_OP = (name, icon, op, words, more) => [name, words || '', T(name, icon, { type: 'window', op }, more)];
const SHOW = (live, title, more) => { const l = LIVE.find((x) => x[0] === live); return l && [l[1], l[3], L(live, title, more)]; };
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
    ['Open a program or file', 'launch start app game exe', T('Open', 'rocket', web(''))], ['Close a program', 'quit exit', T('Close', 'square-x', { type: 'close_app', app: '', force: false })],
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
    KEYS('Private window', 'hat-glasses', CS, 'KeyN', 'incognito', { title: 'Private' }), KEYS('Bookmark', 'star', TC, 'KeyD', 'favourite'), KEYS('Bigger', 'zoom-in', TC, 'Equal', 'zoom'), KEYS('Smaller', 'zoom-out', TC, 'Minus', 'zoom'), ['Full screen', '', T('Full', 'maximize', IS_MAC ? hot(9, 'KeyF') : hot(0, 'F11'))], KEYS('Address bar', 'text-cursor-input', TC, 'KeyL', 'url', { title: 'Address' }), KEYS('Page top', 'arrow-up-to-line', IS_MAC ? 8 : 0, IS_MAC ? 'ArrowUp' : 'Home', 'scroll', { title: 'Top' }),
  ]],
  ['Windows and computer', FX.orange, [
    WIN_OP('Lock the computer', 'lock', 'lock', '', { title: 'Lock' }), WIN_OP('Sleep', 'moon', 'sleep', 'standby'), WIN_OP('Shut down', 'power', 'shutdown', 'off', { color: FX.red }), WIN_OP('Restart', 'rotate-cw', 'restart', 'reboot'), WIN_OP('Screenshot', 'crop', 'screenshot', 'snip capture'), WIN_OP('Show the desktop', 'monitor', 'desktop', '', { title: 'Desktop' }), WIN_OP('All windows', 'layout-grid', 'overview', 'task view', { title: 'Windows' }), WIN_OP('Last window', 'arrow-left-right', 'switch', 'alt tab', { title: 'Switch' }),
    WIN_OP('Minimize', 'minimize-2', 'minimize', 'window'), WIN_OP('Maximize', 'maximize-2', 'maximize', 'window full'), WIN_OP('Close window', 'x', 'close', '', { title: 'Close' }), IS_WIN && WIN_OP('Keep on top', 'pin', 'top', 'window always', { title: 'On top', on: 'On top' }), !IS_MAC && WIN_OP('Left half', 'panel-left', 'left', 'window snap', { title: 'Left' }), !IS_MAC && WIN_OP('Right half', 'panel-right', 'right', 'window snap', { title: 'Right' }), !IS_MAC && WIN_OP('Next screen', 'monitor-up', 'monitor', 'window move', { title: 'Screen' }),
    IS_WIN && KEYS('New desktop', 'copy-plus', WINKEY | 1, 'KeyD', 'virtual', { title: 'New desk' }), IS_WIN && KEYS('Next desktop', 'arrow-right-to-line', WINKEY | 1, 'ArrowRight', 'virtual', { title: 'Desk +' }), IS_WIN && KEYS('Previous desktop', 'arrow-left-to-line', WINKEY | 1, 'ArrowLeft', 'virtual', { title: 'Desk -' }), IS_WIN && KEYS('Emoji', 'party-popper', WINKEY, 'Period', 'smile symbols'), IS_WIN && ['Mouse click', 'left button', T('Click', 'mouse-pointer-click', { type: 'click', button: 'left', double: false })],
  ]],
  ['Time', FX.amber, [
    ['Focus timer', 'pomodoro work break', FOCUS_KEY], ['Stopwatch', 'lap time', T('', '', { type: 'stopwatch' }, { hold: { type: 'reset' } })],
    ...[[1, 'egg'], [3, 'tea'], [5, ''], [10, ''], [15, ''], [30, 'half hour'], [60, 'hour']].map(([m, w]) => [`Timer, ${m} min`, 'countdown ' + w, T(`${m} min`, '', { type: 'timer', seconds: m * 60 }, { hold: { type: 'reset' } })]),
  ]],
  ['Gaming', FX.pink, [
    IS_WIN && KEYS('Save a clip', 'clapperboard', WINKEY | ALT, 'KeyG', 'xbox game bar record', { title: 'Clip' }), IS_WIN && KEYS('Record the game', 'circle-dot', WINKEY | ALT, 'KeyR', 'xbox game bar', { title: 'Record' }), IS_WIN && KEYS('Game Bar', 'gamepad-2', WINKEY, 'KeyG', 'xbox'), IS_WIN && KEYS('HDR on or off', 'sun', WINKEY | ALT, 'KeyB', 'display', { title: 'HDR' }),
    ['Push to talk', 'voice hold key', T('Talk', 'mic', { type: 'hotkey', mods: 0, keys: [] })], ['Roll the dice', 'random chance', T('Dice', 'dices', { type: 'random', steps: [1, 2, 3, 4, 5, 6].map((n) => ({ type: 'text', text: String(n) })) })], KEYS('Quick save', 'save', 0, 'F5'), KEYS('Quick load', 'folder-open', 0, 'F9'),
  ]],
  ['Video and pictures', FX.violet, [
    KEYS('Play the timeline', 'play', 0, 'Space', 'premiere resolve', { title: 'Play' }), KEYS('Cut here', 'scissors', TC, 'KeyK', 'premiere split'), KEYS('Mark in', 'log-in', 0, 'KeyI', 'premiere resolve'), KEYS('Mark out', 'log-out', 0, 'KeyO', 'premiere resolve'), KEYS('Marker', 'map-pin', 0, 'KeyM', 'premiere resolve'), KEYS('Export video', 'share', TC, 'KeyM', 'premiere', { title: 'Export' }),
    KEYS('Brush', 'brush', 0, 'KeyB', 'photoshop paint'), KEYS('Eraser', 'eraser', 0, 'KeyE', 'photoshop'), KEYS('Move tool', 'move', 0, 'KeyV', 'photoshop', { title: 'Move' }), KEYS('Pick a colour', 'pipette', 0, 'KeyI', 'photoshop eyedropper', { title: 'Colour' }), KEYS('Brush bigger', 'circle-plus', 0, 'BracketRight', 'photoshop size', { title: 'Bigger' }), KEYS('Brush smaller', 'circle-minus', 0, 'BracketLeft', 'photoshop size', { title: 'Smaller' }), KEYS('Free transform', 'scaling', TC, 'KeyT', 'photoshop resize', { title: 'Transform' }), KEYS('New layer', 'layers-plus', CS, 'KeyN', 'photoshop', { title: 'Layer' }),
  ]],
  ['Programming', FX.green, [
    KEYS('Run', 'play', 0, 'F5', 'debug start'), KEYS('Stop running', 'square', SHIFT, 'F5', 'debug', { title: 'Stop' }), KEYS('Breakpoint', 'circle-dot', 0, 'F9', 'debug', { title: 'Break' }), KEYS('Step over', 'step-forward', 0, 'F10', 'debug'), KEYS('Step into', 'corner-right-down', 0, 'F11', 'debug'), KEYS('Go to definition', 'locate', 0, 'F12', 'code', { title: 'Define' }), KEYS('Commands', 'square-terminal', CS, 'KeyP', 'vs code palette'), KEYS('Comment', 'message-square-code', TC, 'Slash', 'code'), KEYS('Rename', 'pencil', 0, 'F2', 'code'), KEYS('Find in files', 'file-search', CS, 'KeyF', 'search code', { title: 'Search' }),
  ]],
  ['Several actions', FX.amber, [
    ['Several steps', 'multi action macro sequence', T('Steps', 'list-checks', { type: 'multi', steps: [] })], ['Switch between two actions', 'alternate toggle', T('Switch', 'repeat', { type: 'cycle', steps: [NONE, NONE] })], ['A random action', 'chance', T('Random', 'shuffle', { type: 'random', steps: [NONE, NONE] })],
  ]],
  ['Mac Deck', FX.blue, [
    ['Go to a page', 'folder open', T('Page', 'folder', { type: 'page', target: '' })], ['Next page', '', T('Next', 'chevron-right', { type: 'page', target: 'next' })], ['Previous page', '', T('Previous', 'chevron-left', { type: 'page', target: 'prev' })], ['Page before', 'back return', T('Back', 'corner-up-left', { type: 'page', target: 'back' })], ['First page', 'home', T('Home', 'house', { type: 'page', target: 'home' })],
    ['Deck brighter', 'brightness light', T('Brighter', 'sun', { type: 'deck', op: 'brighter', level: 10 }, { more: { repeat: true } })], ['Deck dimmer', 'brightness dark', T('Dimmer', 'sun-dim', { type: 'deck', op: 'dimmer', level: 10 }, { more: { repeat: true } })], ['Deck off', 'sleep screen dark', T('Deck off', 'moon-star', { type: 'deck', op: 'sleep', level: 0 })],
  ]],
].map(([group, color, list]) => ({ group, color, list: list.filter(Boolean).map(([name, words, t]) => ({ id: `${group}/${name}`, name, words, group, t: { ...(color ? { color } : {}), ...t } })) }));
const ALL_PRESETS = PRESETS.flatMap((g) => g.list);

// Whether a key is still as its premade button was. Filling in what that left open does not make it a custom one.
function isPreset(key, p) {
  const t = p.t, a = key.action || NONE, b = t.action || NONE;
  const same = (x, y) => Object.keys(y).every((f) => {
    if (f === 'name' && x.type === 'obs') return true;
    if (y[f] === '' || (Array.isArray(y[f]) && !y[f].length) || (f === 'mods' && !(y.keys || [0]).length)) return true;
    if (f === 'steps') return true;
    return canon(x[f]) === canon(y[f]);
  });
  const icon = key.design && key.design.layers.length === 1 ? key.design.layers[0].icon : key.icon || '', color = key.design ? (key.design.layers[0] || {}).color : key.icon_color;
  return a.type === b.type && same(a, b) && key.title === (t.title || '') && icon === (t.icon || '') && (!icon || color === (t.color || '#ffffff')) && (!key.image || !!icon) && (key.live || '') === (t.live || '')
    && key.bg === (t.bg || '#000000') && key.title_size === 26 && key.title_color === '#ffffff' && !key.title_font && !key.title_style && (key.design ? key.design.layers[0].fx || '' : '') === (t.fx || '');
}
async function usePreset(i, p) {
  const was = page().keys[i], key = p.key ? clone(p.key) : await keyFrom(p.t);
  delete key.pinned;
  if (p.id) key.made_from = p.id;
  if (was.pinned) key.pinned = true;
  if (p.blank) Object.assign(key, blankKey(), was.pinned ? { pinned: true } : {});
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
async function choosePreset(i) {
  await loadIcons();
  const [card, close] = dialog('presets'), find = el('input'), groups = el('div', 'groups'), list = el('div', 'buttons'), foot = el('div', 'foot'), x = el('button', 'ghost', 'Cancel');
  const mine = () => (config.buttons || []).map((b) => ({ own: b, name: b.name, words: 'own mine', group: 'My buttons', key: b.key }));
  Object.assign(find, { type: 'search', placeholder: 'Search, for example record, weather, mute, youtube', spellcheck: false });
  const tile = (p) => {
    const b = el('button', 'offer'), t = p.t;
    if (p.key) b.append(keyView(p.key, 72));
    else {
      const k = el('div', 'pk'), f = t && t.icon && icons.find((n) => n[0] === t.icon);
      if (f) k.innerHTML = iconSvg(f[2], t.color || '#ffffff', 34);   // our own bundled file
      else if (t) k.append(el('span', 'sample', LIVE_SAMPLE[t.live] || { time24: '17:32', time12: '5:32 PM', date: 'Wed\n16', volume: '62%', dial1: '◎', dial2: '◎' }[t.live] || { focus: '25:00', stopwatch: '0:00', timer: t.title }[(t.action || {}).type] || t.title || ''));
      if (f && t.title) k.append(el('em', '', t.title));
      b.append(k);
    }
    b.append(el('small', '', p.name));
    if (t && t.live) b.append(el('i', 'badge', 'live'));
    b.title = p.name;
    b.onclick = () => { close(); usePreset(i, p); };
    if (p.own) {
      const d = el('span', 'gone', '✕');
      d.title = 'Take it out of this list';
      d.onclick = (e) => { e.stopPropagation(); if (confirm(`Take "${p.name}" out of your own buttons? Keys made from it stay.`)) { config.buttons = config.buttons.filter((o) => o !== p.own); changed({ grid: false }); draw(); } };
      b.append(d);
    }
    return b;
  };
  const draw = () => {
    const text = find.value.trim(), names = ['', ...(mine().length ? ['My buttons'] : []), ...PRESETS.map((g) => g.group)];
    if (!names.includes(presetGroup)) presetGroup = '';
    groups.replaceChildren(...names.map((g) => {
      const b = el('button', 'ghost' + (!text && g === presetGroup ? ' on' : ''), g || 'All');
      b.onclick = () => { presetGroup = g; find.value = ''; draw(); };
      return b;
    }));
    list.replaceChildren();
    list.scrollTop = 0;
    if (text) {
      const hits = search(text, [...mine(), ...ALL_PRESETS], (p) => [p.name, `${p.words} ${p.group} ${(p.t && p.t.title) || ''}`]);
      list.append(...hits.slice(0, 80).map(tile));
      if (!hits.length) list.append(el('p', 'hint wide', 'Nothing fits. Start from a blank button, and choose what it does under "When pressed".'));
      return;
    }
    const blank = tile({ blank: true, name: 'Blank', t: { title: '+' } });
    if (!presetGroup) list.append(blank);
    for (const g of [{ group: 'My buttons', list: mine() }, ...PRESETS]) if (g.list.length && (!presetGroup || g.group === presetGroup)) list.append(el('h3', 'wide', g.group), ...g.list.map(tile));
  };
  find.oninput = draw;
  find.onkeydown = (e) => { const b = list.querySelector('button.offer'); if (e.key === 'Enter' && find.value.trim() && b) b.click(); };
  x.onclick = close;
  foot.append(el('p', 'hint', 'You can change everything afterwards. What a button still needs is outlined in red.'), el('span', 'spacer'), x);
  const cols = el('div', 'cols');
  cols.append(groups, list);
  card.append(el('h1', '', `A button for key ${keyNo(i)}`), find, cols, foot);
  draw();
  find.focus();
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
  card.append(el('h1', '', `Use the style of key ${keyNo(i)}`), check('Background colour', true, (v) => { want.bg = v; }), check('Title: font, size, colour and place', true, (v) => { want.title = v; }));
  if (color) card.append(check('Colour of the icons', true, (v) => { want.icon = v; }));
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
