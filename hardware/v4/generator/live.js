// Prices of today from Mouser, for the page. Mouser lets a web page ask with a key that everybody can get for free. The key only goes
// to Mouser. DigiKey and LCSC need a secret that must not be in a page, so their prices stay a list with a date.
'use strict';
const same = (t) => String(t).toUpperCase().replace(/[^A-Z0-9]/g, '');
/** [[from how many, dollars]], or nothing when the prices are not in US dollars. */
function steps(part) {
  const list = (part.PriceBreaks || []).filter((b) => b.Currency === 'USD').map((b) => [+b.Quantity, parseFloat(String(b.Price).replace(/[^\d.]/g, ''))]).filter(([n, p]) => n > 0 && p > 0).sort((a, b) => a[0] - b[0]);
  return list.length ? list : null;
}
/** parts: part numbers. Returns {found: Map(number -> {p, shop, stock}), other: true when the prices came in another currency}. */
async function ask(key, parts, get = fetch) {
  const found = new Map(); let other = false;
  for (let i = 0; i < parts.length; i += 10) {
    const some = parts.slice(i, i + 10);
    const r = await get('https://api.mouser.com/api/v1/search/partnumber?apiKey=' + encodeURIComponent(key), { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer', body: JSON.stringify({ SearchByPartRequest: { mouserPartNumber: some.join('|'), partSearchOptions: 'Exact' } }) });
    if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'Mouser allows no more questions for now. Try again later.' : `Mouser answered with error ${r.status}.`);
    const a = await r.json();
    if (a.Errors && a.Errors.length) throw new Error(a.Errors.some((e) => e.PropertyName === 'API Key') ? 'Mouser does not know this key.' : `Mouser says: ${a.Errors[0].Message}`);
    for (const q of (a.SearchResults && a.SearchResults.Parts) || []) {
      const n = some.find((m) => same(m) === same(q.ManufacturerPartNumber)); if (!n) continue;
      const p = steps(q), stock = parseInt(q.AvailabilityInStock, 10) || 0; if (!p) { other = other || (q.PriceBreaks || []).length > 0; continue; }
      const old = found.get(n); if (!old || stock > old.stock) found.set(n, { p, shop: 'Mouser', stock });
    }
  }
  return { found, other };
}
module.exports = { ask };
