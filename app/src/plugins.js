// Plugins in the editor: choosing their actions, showing their settings pages, installing and removing.

let plugins = [];               // what is installed, from the engine
const pluginPics = new Map();   // 'page.key' -> the picture last drawn on the deck, and of which action
function keepPicture(p, n, url) {
  const k = ((config.pages.find((x) => x.id === p) || {}).keys || [])[n];
  if (k) pluginPics.set(`${p}.${n}`, { url, of: k.action.action || drawnAs(k) });
}

async function loadPlugins() {
  plugins = await invoke('list_plugins').catch(() => []);
}
const pluginOf = (a) => plugins.find((p) => p.id === a.plugin);
const pluginAction = (a) => ((pluginOf(a) || {}).actions || []).find((x) => x.id.toLowerCase() === a.action.toLowerCase());

// Where a plugin action is: 'key' 0-14, or 'dial' 100 and 101.
function pluginPicture(key, at) {
  const last = at && pluginPics.get(at);
  if (key.action.type !== 'plugin') return (last && drawnAs(key) && last.of === drawnAs(key) && last.url) || '';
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
    const a = p && (n >= 100 ? (p.dials[n - 100] || {}).plugin : (p.keys[n] || {}).action);
    if (a && a.type === 'plugin') a.settings = clone(settings);
  };
  put(config.pages);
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
    d.append(head, el('p', 'hint', `${p.version ? 'Version ' + p.version : ''}${p.author ? ' by ' + p.author : ''}. ${p.error ? 'Stopped: ' + p.error : p.running ? 'Running' : 'Not running, because no key uses it'}.`));
    box.append(d);
  }
  const r = el('div', 'row'), add = el('button', 'ghost', 'Install a plugin…');
  add.onclick = async () => {
    try {
      const got = await invoke('pick_plugin');
      if (!got) return;
      const [path, p] = got;
      const old = plugins.find((x) => x.id === p.id);
      if (!confirm(`${old ? 'Replace' : 'Install'} "${p.name}"${p.version ? ' ' + p.version : ''}${p.author ? ' by ' + p.author : ''}?\n\n${p.description ? p.description + '\n\n' : ''}A plugin is a program: it can do everything on this computer that you can. Only install plugins you trust.`)) return;
      await invoke('install_plugin', { path });
      toast(`${p.name} is installed. Choose its actions under "When pressed".`);
    } catch (e) { toast(String(e), true); }
  };
  r.append(add);
  box.append(r, el('p', 'hint', 'Takes .streamDeckPlugin files, .zip files and the manifest.json of an unpacked plugin. Many plugins made for the Stream Deck work; protected ones from its store do not.'));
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
    const at = [`#grid .key[data-key="${n}"]`, ...(sel.kind === 'key' && sel.index === n ? ['#inspector .preview .key'] : [])];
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
