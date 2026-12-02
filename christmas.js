/* Christmas Food (web) - your Christmas Food tab turned into a price comparison and a shopping plan.
   Browse: pick a type of food and see every shop's price, offers first.
   My list: tick products, or whole types (the app then finds the best shop for them).
   Plan: "these items at Tesco, these at Aldi...", with the offers worked out and ideas to complete a multi-buy. */
(function () {
  'use strict';
  const A = window.GRApp, G = window.GR, X = window.XmasLogic, el = A.el;
  const S = () => A.settings();
  const box = () => document.getElementById('christmas');
  const CACHE = 'gr_xmas_cache_v2', PICKS = 'gr_xmas_picks_v2', BOUGHT = 'gr_xmas_bought_v1', VIEW = 'gr_xmas_view_v2';
  const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
  const FALLBACK = { Tesco: '#00539f', "Sainsbury's": '#f06c00', Morrisons: '#007531', 'M&S': '#a3a3a3', Aldi: '#00aadb', Lidl: '#0050aa', Waitrose: '#5a8f29', 'Co-op': '#00b1eb' };
  const hhmm = () => new Date().toTimeString().slice(0, 5);

  const load = (key, fallback) => { try { return Object.assign(fallback, JSON.parse(localStorage.getItem(key) || '{}')); } catch (e) { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { A.toast("Couldn't save - this device's storage is full."); } };

  let products = [], types = [], loaded = false, lastText = null, lastFetch = 0;
  let picks = load(PICKS, { items: {}, types: {}, any: {} });
  let bought = load(BOUGHT, { ids: {} });
  let V = load(VIEW, { tab: 'browse', type: null, section: 'All', offers: false, sort: 'Best value', find: '' });
  const persistPicks = () => save(PICKS, picks), persistView = () => save(VIEW, V);

  // ------------------------------------------------------------------ reading the sheet
  function setData(text) {
    const parsed = X.parseProducts(G.parseCsv(text.replace(/^\uFEFF/, '')));
    products = parsed.products; types = parsed.types; loaded = true;
    if (V.type && !types.includes(V.type)) V.type = null;
    return parsed;
  }
  function csvUrl() {
    const own = (S().xmasSheetUrl || '').trim();
    return own || G.sheetCsvUrl(S(), S().xmasSheetTab || 'Christmas Food');
  }
  async function refresh(manual) {
    const url = csvUrl();
    if (!url) { A.setStatus("The sheet link in Settings isn't valid", 'christmas'); return; }
    A.setStatus('Refreshing...', 'christmas');
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('the sheet answered with error ' + r.status);
      const text = await r.text();
      if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('Google asked for a login - share the sheet as "Anyone with the link can view"');
      const parsed = setData(text);
      try { localStorage.setItem(CACHE, text); } catch (e) { /* too big - fine */ }
      lastText = text; lastFetch = Date.now();
      A.setStatus(`Updated ${hhmm()}  \u00B7  ${products.length} products` + (parsed.skipped ? `  \u00B7  ${parsed.skipped} rows skipped (no price?)` : ''), 'christmas');
      if (manual) A.toast(parsed.skipped ? `Up to date - ${parsed.skipped} rows had no readable price and were skipped` : 'Up to date');
      render();
    } catch (e) {
      const hint = e instanceof TypeError ? "couldn't reach the sheet (if you're online, try a 'Publish to web' link in Settings)" : e.message;
      A.setStatus(loaded ? 'Offline - showing saved data' : "Couldn't load: " + hint, 'christmas');
      if (manual) A.toast("Couldn't refresh: " + hint);
      render();
    }
  }
  function loadCache() {
    const text = localStorage.getItem(CACHE);
    if (!text) return;
    try { lastText = text; setData(text); A.setStatus('Showing saved data', 'christmas'); } catch (e) { lastText = null; }
  }

  // ------------------------------------------------------------------ small helpers
  const colour = shop => ((S().xmasStores || []).find(s => s.name === shop) || {}).color || FALLBACK[shop] || '#8fa0a6';
  const cardFor = shop => ((S().xmasStores || []).find(s => s.name === shop) || {}).card || '';
  const money = n => gbp.format(n);
  function unitText(u) {
    if (!u) return '';
    if (u.kind === 'piece') return u.value < 1 ? (Math.round(u.value * 1000) / 10) + 'p each' : money(u.value) + ' each';
    return money(u.value) + ' / 100g';
  }
  const packText = p => p.count ? p.count + ' pack' : p.grams ? (p.grams >= 1000 ? p.grams / 1000 + 'kg' : p.grams + 'g') : (p.packText && p.packText !== '-' ? p.packText.replace(/"/g, '') : 'pack size not listed');
  const dealChip = p => p.deal.kind && p.deal.kind !== 'note' ? el('span', { class: 'xm-deal' + (X.multi(p.deal) ? ' multi' : '') }, p.deal.text) : null;
  const stepper = (qty, onchange) => el('div', { class: 'xm-step' },
    el('button', { 'aria-label': 'One less', onclick: () => onchange(qty - 1) }, '\u2212'), el('b', {}, String(qty)), el('button', { 'aria-label': 'One more', onclick: () => onchange(qty + 1) }, '+'));
  const pickCount = () => Object.keys(picks.items).length + Object.keys(picks.types).length + Object.keys(picks.any).length;
  const byId = id => products.find(p => p.id === id);

  function setItem(id, qty) { if (qty > 0) picks.items[id] = Math.min(qty, 99); else delete picks.items[id]; persistPicks(); render(); }
  function setType(type, qty) { if (qty > 0) picks.types[type] = Math.min(qty, 99); else delete picks.types[type]; persistPicks(); render(); }
  // "Any of these": one group per type; the app picks the best `qty` of the ticked options
  const modeOf = p => picks.items[p.id] ? 'must' : (picks.any[p.type] && picks.any[p.type].ids[p.id]) ? 'any' : '';
  function setMode(p, mode) {
    delete picks.items[p.id];
    const g = picks.any[p.type];
    if (g) { delete g.ids[p.id]; if (!Object.keys(g.ids).length) delete picks.any[p.type]; }
    if (mode === 'must') picks.items[p.id] = 1;
    if (mode === 'any') { const grp = picks.any[p.type] || (picks.any[p.type] = { ids: {}, qty: 1 }); grp.ids[p.id] = 1; }
    persistPicks(); render();
  }
  function setAnyQty(type, qty) { if (picks.any[type]) { picks.any[type].qty = Math.max(1, Math.min(99, qty)); persistPicks(); render(); } }
  const go = (tab, keepScroll) => { V.tab = tab; persistView(); render(); if (!keepScroll) window.scrollTo(0, 0); };

  // ------------------------------------------------------------------ the screen
  function render() {
    const root = box();
    root.replaceChildren();
    const plan = loaded && pickCount() ? X.makePlan(products, picks.items, picks.types, picks.any) : null;
    const tab = (key, label, extra) => el('button', { class: 'xm-tab' + (V.tab === key ? ' on' : ''), onclick: () => go(key) }, label, extra ? el('small', {}, extra) : null);
    root.append(el('div', { class: 'xm-tabs' }, tab('browse', 'Browse'), tab('list', 'My list', pickCount() ? String(pickCount()) : ''), tab('plan', 'Plan', plan ? money(plan.total) : '')));
    if (!loaded) { root.append(el('div', { class: 'xm-empty' }, 'Loading your Christmas Food tab...', el('div', { class: 'meta' }, 'If this stays here, check the sheet link and the tab name in Settings.'))); return; }
    if (!products.length) { root.append(el('div', { class: 'xm-empty' }, 'No products found in the \u201C' + (S().xmasSheetTab || 'Christmas Food') + '\u201D tab.')); return; }
    root.append(V.tab === 'list' ? listView(plan) : V.tab === 'plan' ? planView(plan) : browseView(plan));
    root.append(el('div', { class: 'xm-foot' }, 'Prices and offers come from your Christmas Food tab, so they are only as fresh as your last check. Items with the same offer at the same shop are treated as one multi-buy (3 for 2, 4 for 3, 2 for \u00A34...), and loyalty-card prices are assumed.'));
  }

  // ------------------------------------------------------------------ Browse
  function filterBar(showSort) {
    const section = el('select', { onchange: e => { V.section = e.target.value; persistView(); render(); } }, ['All', 'Chilled', 'Frozen'].map(o => el('option', { value: o }, o)));
    section.value = V.section;
    const offers = el('input', { type: 'checkbox', onchange: e => { V.offers = e.target.checked; persistView(); render(); } }); offers.checked = V.offers;
    const sort = showSort ? el('select', { onchange: e => { V.sort = e.target.value; persistView(); render(); } }, ['Best value', 'Pack price', 'Shop'].map(o => el('option', { value: o }, o))) : null;
    if (sort) sort.value = V.sort;
    return el('div', { class: 'xm-filters' }, el('label', {}, 'Show', section), sort ? el('label', {}, 'Sort', sort) : null, el('label', { class: 'xm-check' }, offers, ' offers only'));
  }
  const passes = p => (V.section === 'All' || p.section.toLowerCase() === V.section.toLowerCase()) && (!V.offers || p.deal.offer);

  function browseView() {
    return V.type ? typeView(V.type) : typeList();
  }

  function typeList() {
    const find = el('input', { type: 'search', placeholder: 'Find a type, e.g. spring rolls', value: V.find, autocomplete: 'off', oninput: e => { V.find = e.target.value; persistView(); fill(); } });
    const holder = el('div', { class: 'xm-types' });
    const fill = () => {
      holder.replaceChildren();
      const q = V.find.trim().toLowerCase();
      const shown = types.filter(t => {
        const inType = products.filter(p => p.type === t && passes(p));
        return inType.length && (!q || t.toLowerCase().includes(q) || inType.some(p => p.name.toLowerCase().includes(q)));
      });
      if (!shown.length) holder.append(el('div', { class: 'xm-empty' }, 'Nothing matches those filters.'));
      for (const t of shown) {
        const list = products.filter(p => p.type === t && passes(p)).sort(X.compareValue);
        const best = list[0];
        const shops = new Set(list.map(p => p.shop)).size, offers = list.filter(p => p.deal.offer).length;
        const picked = !!picks.types[t];
        holder.append(el('div', { class: 'xm-type', onclick: () => { V.type = t; persistView(); render(); window.scrollTo(0, 0); } },
          el('div', { class: 'xm-tmain' }, el('b', {}, t),
            el('small', {}, `${list.length} product${list.length === 1 ? '' : 's'} \u00B7 ${shops} shop${shops === 1 ? '' : 's'}` + (offers ? ` \u00B7 ${offers} on offer` : '')),
            best ? el('small', { class: 'xm-bestline' }, 'Best: ' + (best.dealUnit ? unitText(best.dealUnit) : money(best.dealPrice)) + ' at ' + best.shop) : null),
          el('button', { class: picked ? 'primary' : '', onclick: e => { e.stopPropagation(); setType(t, picked ? 0 : 1); } }, picked ? '\u2713 In list' : '\uFF0B Add type')));
      }
    };
    fill();
    return el('div', {}, el('div', { class: 'xm-search' }, find), filterBar(false),
      el('div', { class: 'meta' }, 'Tap a type to compare shops. \u201CAdd type\u201D lets the app choose the best-value product and shop for you.'), holder);
  }

  function typeView(type) {
    const list = products.filter(p => p.type === type && passes(p));
    const sorters = { 'Best value': X.compareValue, 'Pack price': (a, b) => a.dealPrice - b.dealPrice || a.shop.localeCompare(b.shop), Shop: (a, b) => a.shop.localeCompare(b.shop) || X.compareValue(a, b) };
    list.sort(sorters[V.sort] || X.compareValue);
    const bestId = list.length ? list.slice().sort(X.compareValue)[0].id : null;
    const qty = picks.types[type] || 0;
    const head = el('div', { class: 'xm-thead' },
      el('button', { onclick: () => { V.type = null; persistView(); render(); window.scrollTo(0, 0); } }, '\u2190 All types'),
      el('h3', {}, type),
      qty ? el('div', { class: 'xm-trow' }, el('span', {}, 'Best shop chosen for me:'), stepper(qty, n => setType(type, n)))
        : el('button', { class: 'primary', onclick: () => setType(type, 1) }, '\uFF0B Add whole type (app picks the best)'));
    const grp = picks.any[type];
    const anyRow = grp ? el('div', { class: 'xm-trow xm-anyrow' }, el('span', {}, `Any of these: ${Object.keys(grp.ids).length} ticked, I need`), stepper(grp.qty, n => setAnyQty(type, n))) : null;
    const rows = list.map(p => {
      const mode = modeOf(p), on = !!mode;
      const cb = el('input', { type: 'checkbox', 'aria-label': 'Add ' + p.name, onchange: e => setMode(p, e.target.checked ? 'must' : '') }); cb.checked = on;
      const pill = (m, label) => el('button', { class: 'xm-pill' + (mode === m ? ' on' : ''), onclick: e => { e.stopPropagation(); setMode(p, m); } }, label);
      const details = el('div', { class: 'xm-more', hidden: true }, [p.notes, p.date ? 'Checked ' + p.date : '', p.deal.kind === 'note' ? p.deal.text : ''].filter(Boolean).join('  \u00B7  ') || 'No extra notes.');
      return el('div', { class: 'xm-prod' + (on ? ' on ' + mode : '') + (p.id === bestId ? ' best' : '') },
        el('i', { style: { background: colour(p.shop) } }), cb,
        el('div', { class: 'xm-pmain', onclick: () => { details.hidden = !details.hidden; } },
          el('b', {}, p.name), el('small', {}, [p.shop, packText(p), p.section].filter(Boolean).join('  \u00B7  ')), dealChip(p),
          on ? el('div', { class: 'xm-pills' }, pill('must', 'Must have'), pill('any', 'Any of these')) : null, details),
        el('div', { class: 'xm-pprice' },
          el('b', {}, money(X.multi(p.deal) ? p.dealPrice : p.price)),
          X.multi(p.deal) ? el('small', {}, 'each, ' + (p.deal.kind === 'free' ? 'buy ' + p.deal.k : 'any ' + p.deal.k) + ' (' + money(p.price) + ' on its own)') : (p.was ? el('small', {}, 'was ' + money(p.was)) : null),
          p.dealUnit ? el('small', { class: 'xm-unit' }, unitText(p.dealUnit)) : null,
          p.id === bestId ? el('small', { class: 'xm-star' }, '\u2605 best value') : null));
    });
    return el('div', {}, head, anyRow, filterBar(true), list.length ? rows : el('div', { class: 'xm-empty' }, 'No products match those filters.'),
      el('div', { class: 'meta' }, 'Tick a product, then choose: \u201CMust have\u201D always goes on your list; \u201CAny of these\u201D lets the app buy only the best one(s) of the options you tick. Tap a product for its notes.'));
  }

  // ------------------------------------------------------------------ My list
  function listView(plan) {
    if (!pickCount()) return el('div', { class: 'xm-empty' }, 'Nothing in your list yet.', el('div', { class: 'meta' }, 'In Browse, tick products you want, or press \u201CAdd type\u201D and let the app find the best place to buy it.'), el('button', { class: 'primary', onclick: () => go('browse') }, 'Go to Browse'));
    const chosen = {}, chosenAny = {};
    if (plan) for (const a of plan.assignments) { const [kind, ...t] = a.key.split(':'); const name = t.join(':'); ((kind === 'any' ? chosenAny : chosen)[name] = (kind === 'any' ? chosenAny : chosen)[name] || []).push(a.p); }
    const typeRows = Object.entries(picks.types).map(([t, q]) => el('div', { class: 'xm-li' },
      el('div', { class: 'xm-what' }, el('b', {}, t), el('small', {}, 'Best shop chosen by the app'),
        (chosen[t] || []).map(p => el('small', { class: 'xm-bestline' }, `\u2192 ${p.name} at ${p.shop}`)),
        plan && plan.unfilled.includes(t) ? el('small', { class: 'error' }, 'No products found for this type any more') : null),
      stepper(q, n => setType(t, n))));
    const anyRows = Object.entries(picks.any).map(([t, g]) => el('div', { class: 'xm-anygroup' },
      el('div', { class: 'xm-li' }, el('div', { class: 'xm-what' }, el('b', {}, t), el('small', {}, `Buy ${g.qty} of these ${Object.keys(g.ids).length} option${Object.keys(g.ids).length === 1 ? '' : 's'}`)), stepper(g.qty, n => setAnyQty(t, n))),
      Object.keys(g.ids).map(id => {
        const p = byId(id), picked = (chosenAny[t] || []).includes(p);
        return el('div', { class: 'xm-opt' + (picked ? ' picked' : '') }, el('i', { style: { background: p ? colour(p.shop) : '#555' } }),
          el('div', { class: 'xm-what' }, el('b', {}, p ? p.name : 'No longer in the sheet'), p ? el('small', {}, [p.shop, packText(p), money(p.price)].join('  \u00B7  ')) : null, picked ? el('small', { class: 'xm-bestline' }, '\u2605 best choice right now') : null),
          el('button', { 'aria-label': 'Remove option', onclick: () => { delete g.ids[id]; if (!Object.keys(g.ids).length) delete picks.any[t]; persistPicks(); render(); } }, '\u2715'));
      })));
    const itemRows = Object.entries(picks.items).map(([id, q]) => {
      const p = byId(id);
      return el('div', { class: 'xm-li' }, el('i', { style: { background: p ? colour(p.shop) : '#555' } }),
        el('div', { class: 'xm-what' }, el('b', {}, p ? p.name : 'No longer in the sheet'), p ? el('small', {}, [p.shop, packText(p), money(p.price)].join('  \u00B7  ')) : null, p ? dealChip(p) : null),
        stepper(q, n => setItem(id, n)));
    });
    return el('div', {},
      typeRows.length ? [el('h3', {}, 'Types (app chooses the best shop)'), typeRows] : null,
      anyRows.length ? [el('h3', {}, 'Any of these (app picks the best)'), anyRows] : null,
      itemRows.length ? [el('h3', {}, 'Must haves'), itemRows] : null,
      el('div', { class: 'xm-actions' }, el('button', { class: 'primary', onclick: () => go('plan') }, 'See my shopping plan'),
        el('button', { onclick: () => { if (confirm('Clear everything in your list?')) { picks = { items: {}, types: {}, any: {} }; bought = { ids: {} }; persistPicks(); save(BOUGHT, bought); render(); } } }, 'Clear list')));
  }

  // ------------------------------------------------------------------ Plan
  function planView(plan) {
    if (!plan) return el('div', { class: 'xm-empty' }, 'Add some products or types to your list first.', el('button', { class: 'primary', onclick: () => go('browse') }, 'Go to Browse'));
    const summary = el('div', { class: 'xm-summary' },
      el('div', {}, el('small', {}, 'Total'), el('b', {}, money(plan.total))),
      el('div', {}, el('small', {}, 'Saved'), el('b', { class: plan.saved > 0 ? 'good' : '' }, money(plan.saved))),
      el('div', {}, el('small', {}, 'Shops'), el('b', {}, String(plan.shops.length))));
    const cards = plan.shops.map(s => {
      const card = cardFor(s.shop);
      return el('div', { class: 'xm-shop' },
        el('div', { class: 'xm-shead', style: { borderLeftColor: colour(s.shop) } },
          el('div', {}, el('b', {}, s.shop), card ? el('small', {}, 'Use your ' + card) : null), el('b', { class: 'xm-stotal' }, money(s.total))),
        s.lines.map(l => {
          const done = !!bought.ids[l.p.id];
          const cb = el('input', { type: 'checkbox', 'aria-label': 'Bought ' + l.p.name, onchange: e => { if (e.target.checked) bought.ids[l.p.id] = 1; else delete bought.ids[l.p.id]; save(BOUGHT, bought); render(); } }); cb.checked = done;
          const free = l.paid === 0;
          return el('div', { class: 'xm-line' + (done ? ' done' : '') }, cb,
            el('div', { class: 'xm-what' }, el('b', {}, (l.qty > 1 ? l.qty + ' \u00D7 ' : '') + l.p.name),
              el('small', {}, [packText(l.p), l.via.some(k => k.startsWith('any:')) ? 'best of your ' + l.p.type.toLowerCase() + ' options' : l.via.length ? 'best value for ' + l.p.type.toLowerCase() : ''].filter(Boolean).join('  \u00B7  ')), dealChip(l.p)),
            el('span', { class: 'xm-price' + (free ? ' good' : '') }, free ? 'FREE' : money(l.paid)));
        }),
        s.pools.map(pl => poolNote(pl)),
        s.saved > 0 ? el('div', { class: 'meta' }, `Saving ${money(s.saved)} at ${s.shop} against normal prices.`) : null);
    });
    const warn = [];
    if (plan.unfilled.length) warn.push(el('div', { class: 'error' }, 'No products found for: ' + plan.unfilled.join(', ')));
    if (plan.missing.length) warn.push(el('div', { class: 'error' }, plan.missing.length + ' ticked product(s) are no longer in the sheet - remove them in My list.'));
    return el('div', {}, summary, warn, cards,
      el('div', { class: 'xm-actions' }, el('button', { onclick: () => copyPlan(plan) }, 'Copy plan as text'), el('button', { onclick: () => { bought = { ids: {} }; save(BOUGHT, bought); render(); } }, 'Untick all')));
  }

  function poolNote(pl) {
    const head = el('div', { class: 'xm-pool' }, el('b', {}, pl.text), el('small', {}, ` \u00B7 ${pl.n} item${pl.n === 1 ? '' : 's'} in this offer` + (pl.saving > 0 ? ` \u00B7 saving ${money(pl.saving)}` : '')));
    if (!pl.need) return head;
    const noun = pl.need === 1 ? '1 more item' : pl.need + ' more items';
    const chips = (pl.suggestions || []).map(s => el('button', { class: 'xm-sugg', onclick: () => { setItem(s.p.id, (picks.items[s.p.id] || 0) + 1); A.toast('Added ' + s.p.name); } },
      el('span', {}, s.p.name), el('small', {}, [packText(s.p), pl.need === 1 ? (s.extra <= 0 ? 'costs nothing extra!' : '+' + money(s.extra)) : money(s.p.price)].join('  \u00B7  '))));
    return el('div', { class: 'xm-leftover' }, head,
      el('div', { class: 'xm-lead' }, `Add ${noun} to complete this offer:`),
      pl.bundle ? el('button', { class: 'primary', onclick: () => { pl.bundle.products.forEach(p => { picks.items[p.id] = (picks.items[p.id] || 0) + 1; }); persistPicks(); render(); } },
        `Add cheapest ${pl.need}: ${pl.bundle.products.map(p => p.name).join(' + ')} (${pl.bundle.extra <= 0 ? 'no extra cost' : '+' + money(pl.bundle.extra)})`) : null,
      el('div', { class: 'xm-suggs' }, chips.length ? chips : el('small', {}, 'No other products on this offer in the sheet.')));
  }

  function copyPlan(plan) {
    const text = plan.shops.map(s => s.shop + ' - ' + money(s.total) + '\n' + s.lines.map(l => `  ${l.qty > 1 ? l.qty + ' x ' : ''}${l.p.name} (${packText(l.p)}): ${l.paid === 0 ? 'FREE' : money(l.paid)}${l.p.deal.kind && l.p.deal.kind !== 'note' ? ' [' + l.p.deal.text + ']' : ''}`).join('\n')).join('\n\n')
      + `\n\nTotal ${money(plan.total)} (saving ${money(plan.saved)})`;
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => A.toast('Copied'), () => { window.prompt('Copy this:', text); });
  }

  // ------------------------------------------------------------------ hooks for the rest of the app
  function onShow() {
    if (!loaded) loadCache();
    render();
    if (!lastFetch || Date.now() - lastFetch > 60000) refresh(false);
    window.scrollTo(0, 0);
  }
  window.Christmas = { onShow, rerender: render, refresh };
})();
