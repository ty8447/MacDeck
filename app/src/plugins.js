// Plugins in the editor: choosing their actions, showing their settings pages, installing and removing.

let plugins = [];               // what is installed, from the engine
const pluginPics = new Map();   // 'page.key' -> the picture last drawn on the deck, and of which key, as it was set up then
// A key that is changed in the editor shows its example again until the deck has drawn it anew.
const drawnOf = (k) => (k.action.type === 'plugin' ? k.action.action : JSON.stringify(k));
function keepPicture(p, n, url) {
  const k = ((config.pages.find((x) => x.id === p) || {}).keys || [])[n];
  if (k) pluginPics.set(`${p}.${n}`, { url, of: drawnOf(k) });
}

async function loadPlugins() {
  plugins = await invoke('list_plugins').catch(() => []);
}
const pluginOf = (a) => plugins.find((p) => p.id === a.plugin);
const pluginAction = (a) => ((pluginOf(a) || {}).actions || []).find((x) => x.id.toLowerCase() === a.action.toLowerCase());

// Where a plugin action is: the spot of a key (see size.js), or DIAL + the number of a dial.
const DIAL = 3 * 76;   // as in plugins.rs: after the three actions of each of 76 places
function pluginPicture(key, at) {
  const last = at && pluginPics.get(at);
  if (key.action.type !== 'plugin') return (last && last.of === drawnOf(key) && last.url) || '';
  return (last && last.of === key.action.action && last.url) || (!key.image && (pluginAction(key.action) || {}).image) || '';
}

// Adds the plugins' actions to a list of actions. `kind` is 'key' or 'dial'.
function pluginOptions(select, kind, current) {
  let found = false;
  for (const p of plugins) {
    const list = p.actions.filter((a) => a[kind]);
    if (!list.length) continue;
    const g = el('optgroup');
    g.label = p.group || p.name;
    for (const a of list) {
      const o = el('option', '', a.name);
      o.value = `plugin|${p.id}|${a.id}`;
      o.title = a.tooltip;
      if (current.type === 'plugin' && current.plugin === p.id && a.id.toLowerCase() === current.action.toLowerCase()) { o.selected = true; found = true; }
      g.append(o);
    }
    select.append(g);
  }
  if (current.type === 'plugin' && !found) {
    const o = el('option', '', `${current.name || current.action} (plugin not installed)`);
    o.value = 'plugin|';
    o.selected = true;
    select.append(o);
  }
}
function pluginChoice(value) {
  const [, plugin, action] = value.split('|');
  const a = plugins.find((p) => p.id === plugin).actions.find((x) => x.id === action);
  return { type: 'plugin', plugin, action, name: a.name, settings: {} };
}

// The plugin's own settings page. It runs as a separate page that cannot touch this one.
function pluginSettings(a, n) {
  const box = el('div');
  const p = pluginOf(a), act = pluginAction(a);
  if (!p) { box.append(el('p', 'hint', 'This key needs a plugin that is not installed. Install it under Deck settings > Plugins.')); return box; }
  if (p.error) box.append(el('p', 'hint', `The plugin is not running: ${p.error}.`));
  if (!act || !act.settings) return box;
  // the engine only knows what is saved
  const was = held && (held.kind === 'dial' ? held.before.plugin : held.before.action);
  if (held && !(was && was.type === 'plugin' && was.plugin === a.plugin && was.action === a.action)) { box.append(el('p', 'hint', `Save to open the settings of ${a.name}.`)); return box; }
  if (!status.connected || status.page !== pageIdx) box.append(el('p', 'hint', 'The plugin sees this key once its page is showing on the deck.'));
  const f = el('iframe', 'plugin');
  f.sandbox = 'allow-scripts allow-same-origin allow-forms';   // no moving this window elsewhere, no pop-ups
  f.title = `Settings of ${a.name}`;
  const pid = page().id;
  // the engine has to know the key before its settings page can ask about it
  (saveTimer ? save() : Promise.resolve())
    .then(() => invoke('plugin_page', { page: pid, n }))
    .then((url) => { f.src = url; })
    .catch((e) => f.replaceWith(el('p', 'hint', String(e))));
  box.append(f);
  return box;
}
window.addEventListener('message', (e) => {
  const f = document.querySelector('iframe.plugin');
  if (f && e.source === f.contentWindow && e.data && e.data.macdeckHeight > 0) f.style.height = Math.min(900, Math.ceil(e.data.macdeckHeight) + 4) + 'px';
});

// A plugin changed its settings: keep them, without making it a step to undo.
function pluginChanged(pid, n, settings) {
  const put = (pages) => {
    const p = pages.find((x) => x.id === pid);
    const a = p && (n >= DIAL ? (p.dials[n - DIAL] || {}).plugin : (p.keys[n] || {}).action);
    if (a && a.type === 'plugin') a.settings = clone(settings);
  };
  put(config.pages);
  if (held && held.page === pid) put([{ id: pid, [held.kind === 'dial' ? 'dials' : 'keys']: { [held.index]: held.before }, [held.kind === 'dial' ? 'keys' : 'dials']: {} }]);
  const old = JSON.parse(savedPages);
  put(old);
  savedPages = JSON.stringify(old);
}

function pluginList(box) {
  section(box, 'Plugins');
  if (!plugins.length) box.append(el('p', 'hint', 'Plugins add new kinds of keys, made by other people.'));
  for (const p of plugins) {
    const d = el('div', 'step');
    const head = el('div', 'stephead');
    const rm = el('button', 'ghost danger', 'Remove');
    rm.onclick = async () => {
      if (!confirm(`Remove the plugin "${p.name}" and its settings? Keys that use it stay, but do nothing until it is installed again.`)) return;
      try { await invoke('remove_plugin', { id: p.id }); toast('Plugin removed'); } catch (e) { toast(String(e), true); }
    };
    const btns = el('span');
    if (p.error) {
      const again = el('button', 'ghost', 'Start again');
      again.onclick = () => invoke('restart_plugin', { id: p.id });
      btns.append(again);
    }
    btns.append(rm);
    head.append(el('b', '', p.name), btns);
    d.append(head, el('p', 'hint', `${[p.version, p.author].filter(Boolean).join(' · ')} · ${p.error ? tr(`Stopped: ${p.error}`) : tr(p.running ? 'Running' : 'Not running, because no key uses it')}`));
    box.append(d);
  }
  const r = el('div', 'row'), add = el('button', 'ghost', 'Install a plugin…');
  add.onclick = () => installPlugin('pick_plugin');
  const more = el('button', '', 'Get plugins…');
  more.onclick = pluginStore;
  r.append(more, add);
  if (plugins.some((p) => p.error.includes('Node.js'))) {
    const node = el('button', '', 'Get Node.js');
    node.title = 'Fetches it from nodejs.org, only for plugins';
    node.onclick = async () => {
      node.disabled = true;
      node.textContent = 'Fetching…';
      try {
        await invoke('get_node');
        for (const p of plugins.filter((x) => x.error.includes('Node.js'))) await invoke('restart_plugin', { id: p.id });
        toast('Node.js is ready');
      } catch (e) { toast(String(e), true); renderInspector(); }
    };
    r.append(node);
  }
  box.append(r, el('p', 'hint', 'Or drop a .streamDeckPlugin file on this window. Plugins made for the Stream Deck work if they are not protected; what comes from the Elgato Marketplace today usually is.'));
}

// Fetches or picks a plugin, asks, and installs it. True if it was installed.
async function installPlugin(command, args) {
    try {
      const got = await invoke(command, args);
      if (!got) return false;
      const [path, p] = got;
      const old = plugins.find((x) => x.id === p.id);
      if (!confirm(`${old ? tr('Replace') : tr('Install')} "${p.name}"${[p.version, p.author].filter(Boolean).map((x) => ' · ' + x).join('')}?\n\n${p.description ? p.description + '\n\n' : ''}A plugin is a program: it can do everything on this computer that you can. Only install plugins you trust.`)) return false;
      await invoke('install_plugin', { path });
      toast(`${p.name} is installed. Choose its actions under "When pressed".`);
      return true;
    } catch (e) { toast(String(e), true); return false; }
}

// Open plugins, fetched from their makers. Left out: ones for other systems and drivers for other decks.
const NOT_HERE = new RegExp(`${!IS_WIN && !IS_MAC ? '' : 'linux|pipewire|pulse.?audio|uinput|kde connect|openxlr|openwave|openlinkhub|'}devices? (support|plugin)|family devices|mirabox|ajazz|ulanzi|redragon|womier|touchy-pad|rivulus|${IS_MAC ? '' : 'macos|finder tags|apple mail|xcode|osa script|amphetamine|airplane mode'}${IS_WIN ? '' : `${IS_MAC ? '' : '|'}windows`}`, 'i');
async function pluginStore() {
  let gone = null;
  const [card, close] = dialog('store-card', () => gone && gone());
  const find = el('input'), pills = el('div', 'pills'), list = el('div', 'actions store'), end = el('p', 'hint');
  Object.assign(find, { type: 'search', placeholder: 'Search, or paste the GitHub address of a plugin', spellcheck: false });
  const foot = el('div', 'foot'), x = el('button', 'ghost', 'Close');
  x.onclick = close;
  foot.append(el('p', 'hint', 'Open plugins from the list of the OpenAction project. Their makers publish them on GitHub; nobody here has checked them, and not every one works with Mac Deck.'), el('span', 'spacer'), x);
  card.append(el('h1', '', 'Get plugins'), find, pills, list, foot);
  list.append(el('p', 'hint', 'Loading the list…'));
  find.focus();
  let all = [], busy = false, group = '', hits = [], shown = 0;
  const row = (name, about, from, page, have) => {
    const d = el('div', 'offer'), t = el('div'), src = el('button', 'ghost', 'About'), go = el('button', have ? 'ghost' : '', have ? 'Update' : 'Install');
    t.append(el('b', '', name), el('small', '', about));
    src.title = page;
    src.onclick = () => invoke('open_page', { url: page }).catch((e) => toast(String(e), true));
    go.onclick = async () => {
      if (busy) return;
      busy = true;
      go.textContent = 'Fetching…';
      const ok = await installPlugin('get_plugin', { from });
      busy = false;
      go.textContent = ok ? 'Installed' : have ? 'Update' : 'Install';
    };
    d.append(t, src, go);
    list.append(d);
  };
  // The next ones are added when the end of the list comes near.
  const more = () => {
    const room = () => end.getBoundingClientRect().top < list.getBoundingClientRect().bottom + 300;
    while (shown < hits.length && room()) {
      for (const p of hits.slice(shown, shown + 20)) row(p.name, [p.description, p.author].filter(Boolean).join(' · '), p.download_url || p.repository, p.repository, plugins.some((h) => h.id === p.id));
      shown = Math.min(hits.length, shown + 20);
      list.append(end);
      end.textContent = shown < hits.length ? `${shown} of ${hits.length}` : `${hits.length} plugin${hits.length === 1 ? '' : 's'}`;
    }
  };
  list.onscroll = more;
  window.addEventListener('resize', more);
  gone = () => window.removeEventListener('resize', more);
  const drawPills = (found) => {
    pills.replaceChildren();
    if (!all.length) return;
    for (const g of [...PLUGIN_GROUPS.map((x) => x[0]), 'Other']) {
      const n = found.filter((p) => p.groups.includes(g)).length, b = el('button', 'ghost' + (g === group ? ' on' : ''), g);
      b.append(el('small', '', n));
      b.disabled = !n && g !== group;
      b.setAttribute('aria-pressed', g === group);
      b.onclick = () => { group = g === group ? '' : g; draw(); };
      pills.append(b);
    }
    if (group) {
      const b = el('button', 'clear', 'Clear filter ✕');
      b.onclick = () => { group = ''; draw(); };
      pills.append(b);
    }
  };
  const draw = () => {
    const text = find.value.trim();
    list.replaceChildren();
    list.scrollTop = 0;
    pills.hidden = false;
    if (/^(https:\/\/)?github\.com\/[^/]+\/[^/]+/i.test(text)) {
      pills.hidden = true;
      hits = [];
      const url = text.startsWith('https') ? text : 'https://' + text;
      return row(url.split('/').slice(3, 5).join('/'), 'The newest version from this project', url, url);
    }
    const found = text ? search(text, all, (p) => [p.name, `${p.description || ''} ${p.author}`]) : all;
    drawPills(found);
    hits = group ? found.filter((p) => p.groups.includes(group)) : found;
    shown = 0;
    list.append(end);
    end.textContent = '';
    more();
    if (all.length && !hits.length) list.append(el('p', 'hint', group && found.length ? `Nothing in ${group} fits, but ${found.length} in other categories. Clear the filter to see them.` : 'Nothing fits. If the plugin has a project on GitHub, paste its address above.'));
  };
  find.oninput = draw;
  try {
    const got = await invoke('plugin_catalogue');
    all = Object.entries(got).map(([id, p]) => ({ ...p, id: id.toLowerCase(), groups: pluginGroups(p) }))
      .filter((p) => p.name && /^https:\/\/github\.com\//.test(p.repository) && !NOT_HERE.test(`${p.name} ${p.description || ''} ${p.author}`))
      .sort((a, b) => a.name.localeCompare(b.name));
    draw();
  } catch (e) { list.replaceChildren(el('p', 'hint', String(e))); }
}

async function startPlugins() {
  await loadPlugins();
  for (const [p, n, url] of await invoke('plugin_pictures').catch(() => [])) keepPicture(p, n, url);
  listen('plugins', async () => {
    await loadPlugins();
    renderGrid();
    if (!['INPUT', 'TEXTAREA', 'IFRAME'].includes(document.activeElement.tagName)) renderInspector();
  });
  listen('plugin-settings', (e) => pluginChanged(...e.payload));
  listen('plugin-picture', (e) => {
    const [p, n, url] = e.payload;
    keepPicture(p, n, url);
    if (p !== page().id) return;
    // the grid shows what the deck shows; the editor beside it shows how the key is set up, except for plugins, which draw it themselves
    const k = page().keys[n], plugin = k && k.action.type === 'plugin';
    const at = [`#grid .key[data-key="${n}"]`, ...(plugin && sel.kind === 'key' && sel.index === n ? ['#inspector .preview .key'] : [])];
    for (const cell of document.querySelectorAll(at.join())) {
      // the first picture of a key that shows something takes the place of its example
      let i = cell.querySelector('.plug');
      if (!i) { i = el('img', 'plug'); cell.insertBefore(i, cell.querySelector('.live-text, .num')); }
      i.src = url;
      const t = cell.querySelector('.live-text');
      if (t) t.remove();
    }
  });
}
