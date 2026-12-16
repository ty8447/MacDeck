// Languages. The app is written in English; the translations are in lang/<code>.json, one line per text, where {1}, {2}
// stand for the parts that change. They are put in where text appears on the page, so the rest of the app knows nothing
// about them. What the person wrote, such as names of pages, is marked with `own` and stays as it is.
// A new language: copy a file in lang, translate it, and add it here and in lang.rs.
const LANGS = [['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português']];
const lang = { code: 'en', exact: new Map(), patterns: [], known: new Map() };
const own = (e) => { e.setAttribute('translate', 'no'); return e; };

function langUse(code, texts) {
  Object.assign(lang, { code, exact: new Map(), patterns: [], known: new Map() });
  for (const [en, to] of Object.entries(texts)) {
    lang.exact.set(en, to);
    if (!lang.exact.has(en.toLowerCase())) lang.exact.set(en.toLowerCase(), to);
    if (!en.includes('{}')) continue;
    const parts = en.split('{}').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    lang.patterns.push([new RegExp('^' + parts.map((p, i) => p + (i === parts.length - 1 ? '' : i === parts.length - 2 ? '([^]*)' : '([^]*?)')).join('') + '$', 'i'), to, en.replace(/\{\}/g, '').length]);
  }
  // the most exact one first
  lang.patterns.sort((a, b) => b[2] - a[2]);
}

function tr(text, depth = 0) {
  if (lang.code === 'en' || !text || !/[A-Za-z]{2}/.test(text)) return text;
  if (lang.known.has(text)) return lang.known.get(text);
  const [, before, body, after] = text.match(/^(\s*)([^]*?)(\s*)$/), one = body.replace(/\s+/g, ' ');
  let out = lang.exact.get(one) ?? lang.exact.get(one.toLowerCase());
  if (out === undefined && depth < 4) {
    for (const [re, to] of lang.patterns) {
      const m = re.exec(one);
      if (m) { out = to.replace(/\{(\d)\}/g, (_, n) => tr(m[n] || '', depth + 1)); break; }
    }
    for (const sep of ['\n\n', ' · ', ': ']) if (out === undefined && body.includes(sep)) out = body.split(sep).map((x) => tr(x, depth + 1)).join(sep);
  }
  out = out === undefined ? text : before + out + after;
  if (lang.known.size > 5000) lang.known.clear();
  lang.known.set(text, out);
  return out;
}

const langDone = new WeakMap();   // text nodes, and what was written there
function langNode(n) {
  if (n.nodeType === 3) {
    if (langDone.get(n) === n.data || !n.parentElement || n.parentElement.closest('[translate=no], style, script')) return;
    const t = tr(n.data);
    langDone.set(n, t);
    if (t !== n.data) n.data = t;
  } else if (n.nodeType === 1 && !n.closest('[translate=no]')) {
    for (const a of ['title', 'placeholder', 'aria-label']) if (n.hasAttribute(a)) {
      const was = n.getAttribute(a), key = `_${a}`;
      if (n[key] === was) continue;
      n[key] = tr(was);
      if (n[key] !== was) n.setAttribute(a, n[key]);
    }
    n.childNodes.forEach(langNode);
  }
}

/** `want` is empty for the language of the computer. */
async function langStart(want) {
  const code = LANGS.map((l) => l[0]).find((c) => c === (want || navigator.language.slice(0, 2).toLowerCase())) || 'en';
  if (code === 'en') return;
  langUse(code, (await (await fetch(`lang/${code}.json`)).json()).texts);
  document.documentElement.lang = code;
  langNode(document.body);
  new MutationObserver((l) => l.forEach((m) => (m.type === 'childList' ? m.addedNodes.forEach(langNode) : langNode(m.target))))
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label'] });
  const ask = window.confirm.bind(window);
  window.confirm = (t) => ask(tr(t));
}
if (typeof module !== 'undefined') module.exports = { LANGS, lang, langUse, tr };
