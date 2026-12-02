/* Christmas Food (web) - the thinking part: reading your Christmas Food tab, understanding the
   offers (3 for 2, 4 for 3, 2 for £4 ...), pricing a basket and choosing the best shop for each item.
   No buttons or screens in here. */
(function (root) {
  'use strict';

  const round2 = n => Math.round(n * 100) / 100;
  const txt = s => String(s == null ? '' : s).trim();
  const VALUE_TOLERANCE = 1.35;      // a "type" pick only considers packs within 35% of the best value per piece

  // ---------- reading single cells ----------
  // "£1.75" -> 1.75.  "£3.85 (£2.85 with Nectar)" -> pays 2.85, was 3.85.  "99p" -> 0.99
  function parsePrice(text) {
    const t = txt(text);
    if (/^\d+(\.\d+)?\s*p$/i.test(t)) return { price: round2(parseFloat(t) / 100), was: null };
    const nums = [...t.matchAll(/(\d+(?:\.\d+)?)/g)].map(m => parseFloat(m[1]));
    if (!nums.length) return null;
    const base = nums[0];
    if (/\(/.test(t) && nums.length > 1 && nums[1] < base) return { price: round2(nums[1]), was: round2(base) };
    return { price: round2(base), was: null };
  }

  // "50 pack" -> 50 pieces.  "300 g" / "1.02 kg" -> grams.  Blank or unclear -> neither.
  function parsePack(text, name) {
    const t = txt(text).toLowerCase().replace(/["'~]/g, '').trim();
    if (/per pack/.test(t)) return { count: null, grams: null };
    let m = /(\d+(?:\.\d+)?)\s*kg\b/.exec(t);
    if (m) return { count: null, grams: Math.round(parseFloat(m[1]) * 1000) };
    m = /(\d+(?:\.\d+)?)\s*g\b/.exec(t);
    if (m) return { count: null, grams: Math.round(parseFloat(m[1])) };
    m = /^(\d+)\s*(?:pack|pk|pieces?|pcs?)?$/.exec(t);
    if (m && +m[1] > 0) return { count: +m[1], grams: null };
    if (!t || t === '-') {                                        // Morrisons-style names start with the count: "12 Duck Spring Rolls"
      const n = /^(\d+)\s+[A-Za-z]/.exec(txt(name));
      if (n && +n[1] > 1) return { count: +n[1], grams: null };
    }
    return { count: null, grams: null };
  }

  // Understands the offer wording used in the sheet.
  //  kind 'free'  : in every group of k, the cheapest `free` are free   (3 for 2, 4 for 3, buy 3 get cheapest 1 free)
  //  kind 'fixed' : every k cost `total` together                         (2 for £4)
  //  kind 'info'  : an offer or note the app can't calculate (shown as text)
  function parseDeal(raw) {
    const text = txt(raw);
    const t = text.toLowerCase();
    if (!t || /^none( shown)?$|^-+$/.test(t)) return { text: '', kind: null, offer: false };
    let m = /(\d+)\s*for\s*£\s*(\d+(?:\.\d+)?)/.exec(t);
    if (m && +m[1] >= 2) return { text, kind: 'fixed', k: +m[1], total: parseFloat(m[2]), offer: true };
    m = /(\d+)\s*for\s*(\d+)(?![\d.])/.exec(t);
    if (m && +m[2] < +m[1]) return { text, kind: 'free', k: +m[1], free: +m[1] - +m[2], offer: true };
    m = /buy\s*(\d+)\s*get\s*(?:the\s*)?cheapest\s*(\d+)\s*free/.exec(t);
    if (m && +m[2] < +m[1]) return { text, kind: 'free', k: +m[1], free: +m[2], offer: true };
    if (/^available from/.test(t)) return { text, kind: 'note', offer: false };
    return { text, kind: 'info', offer: true };
  }

  const multi = d => d && (d.kind === 'free' || d.kind === 'fixed');
  const poolKey = p => multi(p.deal) ? p.shop + '|' + p.deal.text.toLowerCase().replace(/\s+/g, ' ') : null;

  // Price of one pack if you buy enough to get the offer on this product alone.
  function dealPackPrice(p) {
    const d = p.deal;
    if (d.kind === 'free') return round2(p.price * (d.k - d.free) / d.k);
    if (d.kind === 'fixed') return round2(Math.min(p.price, d.total / d.k));
    return p.price;
  }

  // Price per piece (or per 100 g) for any pack price.
  function unitOf(p, packPrice) {
    const v = packPrice == null ? p.price : packPrice;
    if (p.count) return { kind: 'piece', value: v / p.count };
    if (p.grams) return { kind: '100g', value: v / (p.grams / 100) };
    return null;
  }

  // ---------- reading the whole tab ----------
  function parseProducts(rows) {
    if (!rows.length) return { products: [], types: [], skipped: 0 };
    const head = rows[0].map(h => txt(h).toLowerCase());
    const find = (...names) => { for (const n of names) { const i = head.findIndex(h => h === n || h.startsWith(n)); if (i >= 0) return i; } return -1; };
    const c = {
      type: find('item'), name: find('product'), shop: find('shop'), pack: find('pack'), price: find('price'),
      dealType: find('deal type'), deal: find('deal details'), section: find('section'), date: find('date'), notes: find('notes'),
    };
    const missing = [['Item', c.type], ['Product or brand', c.name], ['Shop', c.shop], ['Price per pack', c.price]].filter(x => x[1] < 0).map(x => x[0]);
    if (missing.length) throw new Error("Couldn't find these column headings in the Christmas Food tab: " + missing.join(', '));
    const cell = (r, i) => i < 0 ? '' : txt(r[i]);
    const products = []; let skipped = 0; const seen = new Set();
    for (const r of rows.slice(1)) {
      const name = cell(r, c.name), shop = cell(r, c.shop);
      if (!name && !shop && !cell(r, c.price)) continue;           // empty row
      const priced = parsePrice(cell(r, c.price));
      if (!name || !shop || !priced) { skipped++; continue; }
      const packText = cell(r, c.pack);
      const pack = parsePack(packText, name);
      const deal = parseDeal([cell(r, c.dealType), cell(r, c.deal)].filter(Boolean).join(' '));
      const section = cell(r, c.section);
      let id = [shop, name, packText, section].join('|'), n = 2;
      while (seen.has(id)) id = [shop, name, packText, section, n++].join('|');
      seen.add(id);
      products.push({ id, type: cell(r, c.type) || 'Other', name, shop, packText, count: pack.count, grams: pack.grams, price: priced.price, was: priced.was,
        deal, section, date: cell(r, c.date), notes: cell(r, c.notes) });
    }
    for (const p of products) { p.dealPrice = dealPackPrice(p); p.unit = unitOf(p); p.dealUnit = unitOf(p, p.dealPrice); }
    const types = [...new Set(products.map(p => p.type))].sort((a, b) => a.localeCompare(b));
    return { products, types, skipped };
  }

  // Cheapest first: per piece, then per 100 g, then anything we can't compare (by pack price).
  const KIND_ORDER = { piece: 0, '100g': 1 };
  function compareValue(a, b) {
    const ua = a.dealUnit, ub = b.dealUnit;
    const ka = ua ? KIND_ORDER[ua.kind] : 2, kb = ub ? KIND_ORDER[ub.kind] : 2;
    if (ka !== kb) return ka - kb;
    if (ua && ub && ua.value !== ub.value) return ua.value - ub.value;
    return a.dealPrice - b.dealPrice || a.shop.localeCompare(b.shop);
  }

  // ---------- pricing a basket ----------
  // lines: [{ p, qty }].  Items on the same multi-buy at the same shop are pooled together; the cheapest in each group are free.
  function priceBasket(lines) {
    const recs = []; const pools = new Map();
    for (const l of lines) {
      const qty = Math.max(0, Math.floor(l.qty || 0));
      if (!qty) continue;
      const rec = { p: l.p, qty, paid: 0, regular: (l.p.was != null ? l.p.was : l.p.price) * qty, via: l.via || [], viaType: (l.via || []).length };
      recs.push(rec);
      const key = poolKey(l.p);
      if (!key) { rec.paid = l.p.price * qty; continue; }
      if (!pools.has(key)) pools.set(key, []);
      for (let i = 0; i < qty; i++) pools.get(key).push({ rec, price: l.p.price, paid: l.p.price });
    }
    const poolInfo = [];
    for (const [key, units] of pools) {
      units.sort((a, b) => b.price - a.price);
      const d = units[0].rec.p.deal, k = d.k, n = units.length, groups = Math.floor(n / k);
      for (let g = 0; g < groups; g++) {
        if (d.kind === 'free') for (let j = 0; j < d.free; j++) units[g * k + k - 1 - j].paid = 0;
        else {
          const block = units.slice(g * k, (g + 1) * k);
          if (d.total < block.reduce((s, u) => s + u.price, 0)) block.forEach(u => { u.paid = d.total / k; });
        }
      }
      let saving = 0;
      for (const u of units) { u.rec.paid += u.paid; saving += u.price - u.paid; }
      poolInfo.push({ key, shop: units[0].rec.p.shop, deal: d, text: d.text, k, n, groups, leftover: n % k, need: n % k ? k - (n % k) : 0, saving: round2(saving) });
    }
    let total = 0, regular = 0;
    for (const r of recs) { total += r.paid; regular += r.regular; r.paid = round2(r.paid); r.regular = round2(r.regular); }
    return { lines: recs, pools: poolInfo, total: round2(total), regular: round2(regular), saved: round2(regular - total) };
  }

  // ---------- choosing shops ----------
  // Packs a "type" pick may choose from: the good-value ones (so a 6-pack never beats a 50-pack just by being small).
  function candidatesFor(products, type) {
    const all = products.filter(p => p.type === type);
    for (const kind of ['piece', '100g']) {
      const same = all.filter(p => p.dealUnit && p.dealUnit.kind === kind);
      if (same.length) {
        const best = Math.min(...same.map(p => p.dealUnit.value));
        return same.filter(p => p.dealUnit.value <= best * VALUE_TOLERANCE).sort(compareValue);
      }
    }
    return all.sort(compareValue);
  }

  function addLine(lines, p, qty, viaKey) {
    const found = lines.find(l => l.p.id === p.id);
    if (found) { found.qty += qty; if (viaKey) found.via.push(viaKey); } else lines.push({ p, qty, via: viaKey ? [viaKey] : [] });
  }

  // items: { productId: qty }            must-haves - always in the final list
  // types: { 'Spring rolls': qty }       "add the whole type" - the app picks the best-value pack
  // any:   { 'Mozzarella sticks': { ids: { productId: 1 }, qty } }   "any of these" - the app picks the best `qty` of the ones you ticked
  function makePlan(products, items, types, any) {
    const byId = new Map(products.map(p => [p.id, p]));
    const fixed = [], missing = [], unfilled = [], slots = [];
    for (const [id, qty] of Object.entries(items || {})) { const p = byId.get(id); if (p) addLine(fixed, p, qty, null); else missing.push(id); }
    for (const [type, qty] of Object.entries(types || {})) {
      const cands = candidatesFor(products, type);
      if (!cands.length) { unfilled.push(type); continue; }
      for (let i = 0; i < qty; i++) slots.push({ key: 'type:' + type, cands, distinct: false });
    }
    for (const [type, g] of Object.entries(any || {})) {
      const cands = Object.keys(g.ids || {}).map(id => byId.get(id)).filter(Boolean).sort(compareValue);
      if (!cands.length) { unfilled.push(type); continue; }
      for (let i = 0; i < Math.max(1, g.qty || 1); i++) slots.push({ key: 'any:' + type, cands, distinct: cands.length >= (g.qty || 1) });
    }
    const build = assign => {
      const lines = fixed.map(l => ({ p: l.p, qty: l.qty, via: l.via.slice() }));
      assign.forEach((p, i) => addLine(lines, p, 1, slots[i].key));
      return lines;
    };
    // "any of these" asks for different options, so one product can't fill two of its slots (when there are enough to choose from)
    const allowed = assign => assign.every((p, i) => !slots[i].distinct || assign.every((q, j) => j === i || q !== p || slots[j].key !== slots[i].key));
    const objective = assign => { const lines = build(assign); return priceBasket(lines).total + new Set(lines.map(l => l.p.shop)).size * 0.001; };
    const assign = [];
    slots.forEach((s, i) => {
      const free = s.cands.find(c => !s.distinct || !assign.some((q, j) => q === c && slots[j].key === s.key));
      assign.push(free || s.cands[0]);
    });
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (let i = 0; i < slots.length; i++) {
        let best = assign[i], bestObj = objective(assign);
        for (const c of slots[i].cands) {
          if (c === assign[i]) continue;
          const trial = assign.slice(); trial[i] = c;
          if (!allowed(trial)) continue;
          const o = objective(trial);
          if (o < bestObj - 1e-9) { best = c; bestObj = o; }
        }
        if (best !== assign[i]) { assign[i] = best; changed = true; }
      }
      if (!changed) break;
    }
    const assignments = slots.map((s, i) => ({ key: s.key, p: assign[i] }));
    const lines = build(assign);
    const priced = priceBasket(lines);

    // group by shop
    const shops = new Map();
    for (const r of priced.lines) {
      if (!shops.has(r.p.shop)) shops.set(r.p.shop, { shop: r.p.shop, lines: [], pools: [], total: 0, regular: 0 });
      const s = shops.get(r.p.shop); s.lines.push(r); s.total += r.paid; s.regular += r.regular;
    }
    const have = new Set(lines.map(l => l.p.id));
    for (const pool of priced.pools) {
      const s = shops.get(pool.shop); s.pools.push(pool);
      if (!pool.need) { pool.suggestions = []; continue; }
      const cands = products.filter(p => poolKey(p) === pool.key && !have.has(p.id));
      const singles = cands.map(c => ({ p: c, extra: round2(priceBasket(lines.concat([{ p: c, qty: 1 }])).total - priced.total) }))
        .sort((a, b) => a.extra - b.extra || compareValue(a.p, b.p)).slice(0, 5);
      let bundle = null;
      if (pool.need > 1 && cands.length >= pool.need) {
        const picks = cands.slice().sort((a, b) => a.price - b.price).slice(0, pool.need);
        bundle = { products: picks, extra: round2(priceBasket(lines.concat(picks.map(p => ({ p, qty: 1 })))).total - priced.total) };
      }
      pool.suggestions = singles; pool.bundle = bundle;
    }
    const out = [...shops.values()].map(s => Object.assign(s, { total: round2(s.total), regular: round2(s.regular), saved: round2(s.regular - s.total) }))
      .sort((a, b) => b.lines.length - a.lines.length || a.shop.localeCompare(b.shop));
    return { shops: out, total: priced.total, regular: priced.regular, saved: priced.saved, unfilled, missing, assignments };
  }

  const api = { parsePrice, parsePack, parseDeal, parseProducts, compareValue, priceBasket, candidatesFor, makePlan, poolKey, multi, dealPackPrice, unitOf, round2 };
  root.XmasLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
