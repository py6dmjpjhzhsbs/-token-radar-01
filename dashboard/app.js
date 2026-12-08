// Token Radar: renders the board from window.RADAR (data.js, written by main.ts).
// No network, no framework. State lives in the URL hash so a view can be deep-linked.
(function () {
  'use strict';
  var D = window.RADAR;
  var root = document.getElementById('board');
  if (!D || !root) return;
  var M = D.model, FLOOR = D.floor_usd;

  var S = { view: 'board', slug: null, q: '', cat: 'all', chain: 'all',
    status: 'pretoken', sort: 'implied', dir: -1 };
  var lastBoardHash = '';

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    return d >= 365 ? (d / 365).toFixed(1) + 'y' : Math.max(0, Math.round(d)) + 'd';
  }
  function clampGrowth(v) {
    var g = (v === null || v === undefined || !isFinite(v)) ? 0 : v;
    return Math.min(M.growth_cap, Math.max(M.growth_floor, g));
  }
  // The model's arithmetic, run in the page so the breakdown can be checked against the row.
  // It mirrors lib/model.ts impliedValue exactly: the five multipliers are recomputed at full
  // precision from the row's own inputs, because the stored values are rounded to 4dp and
  // multiplying those would miss the board figure on every row.
  function categoryMultiple(r) {
    if (r.category === null || r.category === undefined) return M.base_multiple;
    var m = M.category_multiples[r.category];
    return (typeof m === 'number' && isFinite(m)) ? m : M.base_multiple;
  }
  function sizeMultiple(tvl) {
    if (!(tvl > 0)) return 1;
    return Math.min(1, Math.max(M.size_floor, Math.pow(M.size_reference_usd / tvl, M.size_exponent)));
  }
  function chainMultiple(n) {
    var extra = Math.min(Math.max(n - 1, 0), M.chain_max_extra);
    return 1 + extra * M.chain_step;
  }
  function recompute(r) {
    var cat = categoryMultiple(r);
    var size = sizeMultiple(r.tvl_usd);
    var growth = clampGrowth(r.change_7d);
    var gm = 1 + (growth / 100) * M.growth_weight;
    var age = (r.age_days === null || r.age_days === undefined) ? M.unknown_age_days : r.age_days;
    var mm = M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
    var ch = chainMultiple((r.chains || []).length);
    return { cat: cat, size: size, growth: growth, gm: gm, mm: mm, chain: ch, age: age,
      implied: Math.max(1, Math.round(r.tvl_usd * cat * size * gm * mm * ch)) };
  }
  // Watchlist membership travels with the row: the early radar holds rows above the floor too,
  // so TVL alone cannot tell them apart.
  function isWatch(r) { return r.watchlist === true; }
  function val(r) { return r.live ? r.mcap_usd : r.implied_value_usd; }
  function liveAsRow(l) {
    return { live: true, slug: l.slug, name: l.name, category: l.category, chains: l.chains,
      tvl_usd: l.tvl_usd, change_7d: l.change_7d, mcap_usd: l.mcap_usd,
      rank: null, age_days: null, listed_at: null, implied_value_usd: null,
      growth_multiplier: null, maturity_multiplier: null };
  }

  // A board farm step is one string: the action, then " Cost: … Time: …". Split it back apart
  // for display; a step that does not parse is shown whole rather than dropped.
  function splitStep(s) {
    var ci = s.lastIndexOf(' Cost: ');
    var ti = s.lastIndexOf(' Time: ');
    if (ci < 0 || ti < 0 || ti < ci) return { text: s, cost: '', time: '' };
    var cost = s.slice(ci + 7, ti), time = s.slice(ti + 7);
    if (cost.charAt(cost.length - 1) === '.') cost = cost.slice(0, -1);
    if (time.charAt(time.length - 1) === '.') time = time.slice(0, -1);
    return { text: s.slice(0, ci), cost: cost, time: time };
  }

  // ---- filtering / sorting -------------------------------------------------
  function pool() {
    if (S.status === 'live') return D.live.map(liveAsRow);
    var list = D.rows.slice();
    if (S.status === 'watchlist') list = list.filter(isWatch);
    if (S.status === 'all') list = list.concat(D.live.map(liveAsRow));
    return list;
  }
  function visible() {
    var q = S.q.trim().toLowerCase();
    return pool().filter(function (r) {
      if (S.cat !== 'all' && (r.category || 'Other') !== S.cat) return false;
      if (S.chain !== 'all' && !(r.chains || []).includes(S.chain)) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var k = S.sort, d = S.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (k === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (k === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (k === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (k === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = val(a) === null ? -Infinity : val(a); bv = val(b) === null ? -Infinity : val(b); }
      if (av < bv) return -d;
      if (av > bv) return d;
      return a.slug < b.slug ? -1 : 1;
    });
  }
  function uniq(list, key) {
    var seen = {}, out = [];
    list.forEach(function (r) {
      (key(r) || []).forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
    });
    return out.sort();
  }

  // ---- hash routing ----------------------------------------------------------
  function readHash() {
    var p = new URLSearchParams(location.hash.replace(/^#/, ''));
    var det = p.get('detail');
    if (det) { S.view = 'detail'; S.slug = det; return; }
    S.view = 'board'; S.slug = null;
    var f = p.get('filter');
    if (f === 'watchlist') { S.status = 'watchlist'; S.sort = 'implied'; S.dir = -1; }
    else if (f === 'top-value') { S.status = 'pretoken'; S.sort = 'implied'; S.dir = -1; }
    else if (f === 'growth') { S.status = 'pretoken'; S.sort = 'growth'; S.dir = -1; }
    else if (f === 'tvl') { S.status = 'pretoken'; S.sort = 'tvl'; S.dir = -1; }
    if (p.get('q') !== null) S.q = p.get('q');
    if (p.get('cat')) S.cat = p.get('cat');
    if (p.get('chain')) S.chain = p.get('chain');
    if (p.get('status')) S.status = p.get('status');
    if (p.get('sort')) S.sort = p.get('sort');
  }
  function boardParams() {
    var p = new URLSearchParams();
    if (S.q) p.set('q', S.q);
    if (S.cat !== 'all') p.set('cat', S.cat);
    if (S.chain !== 'all') p.set('chain', S.chain);
    if (S.status !== 'pretoken') p.set('status', S.status);
    if (S.sort !== 'implied') p.set('sort', S.sort);
    return p.toString();
  }
  function syncHash() {
    var h = boardParams();
    lastBoardHash = h;
    history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
  }
  function openDetail(slug) { location.hash = 'detail=' + encodeURIComponent(slug); }
  function closeDetail() { location.hash = lastBoardHash; }

  // ---- board -----------------------------------------------------------------
  function sortBtn(key, label) {
    var on = S.sort === key;
    return '<button type="button" data-action="sort" data-key="' + key + '">' + label +
      (on ? ' <span class="arr">' + (S.dir < 0 ? '\u2193' : '\u2191') + '</span>' : '') + '</button>';
  }
  function statusBtn(v, label) {
    return '<button type="button" data-action="status" data-v="' + v + '" aria-pressed="' + (S.status === v) + '">' + label + '</button>';
  }
  function presetBtn(id, label, on) {
    return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-action="preset" data-v="' + id + '">' + label + '</button>';
  }
  function tableHtml() {
    var list = sorted(visible());
    var cap = S.status === 'live'
      ? 'Live-token protocols: the market\u2019s own values, set aside from the pre-token ranking.'
      : 'Pre-token protocols, strongest value first. Select a row for its valuation breakdown and farm plan.';
    if (!list.length) {
      return '<div class="empty"><h2>No protocol matches that filter</h2>' +
        '<p>Clear the search or pick another category to see the board again.</p>' +
        '<button type="button" class="btn primary" data-action="reset">Clear filters</button></div>';
    }
    var max = Math.max.apply(null, list.map(function (r) { return val(r) || 1; }));
    var rows = list.map(function (r) {
      var g = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var gc = r.change_7d === null ? 'mut' : r.change_7d >= 0 ? 'pos' : 'neg';
      var chains = (r.chains && r.chains.length) ? r.chains.slice(0, 2).join(', ') : '—';
      var tag = !r.live && isWatch(r) ? '<span class="tag watch">\u2605 Watchlist</span>'
        : (!r.live ? '<span class="tag early">Early radar</span>' : '');
      var badge = r.live ? '<span class="badge live">live token</span>' : '<span class="badge pre">no token</span>';
      var v = val(r) || 1;
      return '<tr tabindex="0" data-action="row" data-slug="' + esc(r.slug) + '">' +
        '<td class="num rank' + (r.rank && r.rank <= 3 ? ' top' : '') + '">' + (r.rank === null ? '—' : r.rank) + '</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.category || 'Other') + '</span>' + tag + '</div></td>' +
        '<td>' + esc(r.category || 'Other') + '</td>' +
        '<td>' + esc(chains) + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + gc + '">' + g + '</td>' +
        '<td><div class="valcell"><div class="bar" aria-hidden="true"><i style="width:' + Math.max(3, Math.round(v / max * 100)) + '%"></i></div>' +
        '<span class="num">' + fmtUsd(val(r)) + '</span></div></td>' +
        '<td>' + badge + '</td></tr>';
    }).join('');
    return '<div class="tablewrap"><table><caption>' + esc(cap) + '</caption><thead><tr>' +
      '<th scope="col">' + sortBtn('implied', '#') + '</th>' +
      '<th scope="col">' + sortBtn('name', 'Protocol') + '</th>' +
      '<th scope="col">Category</th><th scope="col">Chain</th>' +
      '<th scope="col">' + sortBtn('tvl', 'TVL') + '</th>' +
      '<th scope="col">' + sortBtn('growth', '7d') + '</th>' +
      '<th scope="col">' + sortBtn('implied', S.status === 'live' ? 'Market cap' : 'Implied value') + '</th>' +
      '<th scope="col">Token</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
  function methodHtml() {
    var cats = uniq(D.rows, function (r) { return [r.category || 'Other']; });
    var catRows = cats.map(function (c) {
      var known = c !== 'Other' && typeof M.category_multiples[c] === 'number';
      var m = known ? M.category_multiples[c] : M.base_multiple;
      return '<tr><td>' + esc(c) + '</td><td class="num">\u00d7 ' + m.toFixed(2) + '</td>' +
        '<td class="mut">' + (known ? '' : 'no live comps — base multiple') + '</td></tr>';
    }).join('');
    return '<section class="panel method"><h2>How implied value is computed</h2>' +
      '<div class="formula">implied = max($1, round( <b>TVL \u00d7 category_multiple \u00d7 size_multiplier \u00d7 growth_multiplier \u00d7 maturity_multiplier \u00d7 chain_multiplier</b> ))</div>' +
      '<ul><li><b>Category multiple.</b> The category\u2019s mcap/TVL, calibrated from the snapshot\u2019s own live protocols (median, winsorized at 3.0, shrunk toward the global median ' + M.base_multiple + ', capped at 1.0). A category with no live comps uses the base multiple ' + M.base_multiple + '. The table below lists the categories on this board.</li>' +
      '<li><b>Size.</b> (' + fmtUsd(M.size_reference_usd) + ' / TVL)<sup>' + M.size_exponent + '</sup>, clamped to [' + M.size_floor + ', 1]. The market pays less per TVL dollar as a protocol grows; a protocol at or below ' + fmtUsd(M.size_reference_usd) + ' of TVL pays the full multiple.</li>' +
      '<li><b>Growth.</b> 1 + clamp(7-day change, ' + M.growth_floor + '%, +' + M.growth_cap + '%) / 100 \u00d7 ' + M.growth_weight + '. A flat week leaves the value untouched; a missing 7-day change counts as 0.</li>' +
      '<li><b>Maturity.</b> ' + M.maturity_floor + ' + min(age, ' + M.maturity_days + 'd) / ' + M.maturity_days + ' \u00d7 ' + M.maturity_range + '. Age is days since first listing; older protocols earn up to ' + (M.maturity_floor + M.maturity_range) + '\u00d7, and an unknown listing date counts as ' + M.unknown_age_days + ' days.</li>' +
      '<li><b>Chain.</b> 1 + ' + M.chain_step + ' \u00d7 min(chains \u2212 1, ' + M.chain_max_extra + '), at most 1.10. Each extra chain, up to five, adds 2%.</li>' +
      '<li><b>One function, every row.</b> The same formula scores all ' + D.board_size + ' pre-token protocols. No name is special-cased and no row is hand-picked.</li>' +
      '<li><b>Data.</b> ' + esc(D.source) + ', sealed snapshot as of <b>' + esc(D.as_of) + '</b>. ' + D.watchlist_size + ' watchlist protocols, plus ' + D.early_size + ' early-radar rows outside the watchlist — 20 of them above the $' + Math.round(FLOOR / 1e6) + 'M TVL floor; ' + D.live_size + ' live-token protocols are set aside.</li></ul>' +
      '<div class="tablewrap"><table class="catmult"><caption>Category multiples on this board</caption><thead><tr><th scope="col">Category</th><th scope="col">Multiple</th><th scope="col"></th></tr></thead><tbody>' + catRows + '</tbody></table></div>' +
      '<p class="note"><b>Honest limits.</b> Implied value is this project\u2019s own estimate, not a price and not a prediction that a token will launch. \u201cNo token\u201d means only that the snapshot records no market cap, no CoinGecko id and no symbol for the protocol. Farm plans are generic steps derived from category, chain, TVL and age — not financial advice.</p></section>';
  }
  function boardHtml() {
    var cats = uniq(D.rows.concat(D.live), function (r) { return [r.category || 'Other']; });
    var chains = uniq(D.rows.concat(D.live), function (r) { return r.chains || []; });
    var opt = function (v, cur) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; };
    var sortOpts = [['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7-day change'], ['name', 'Name'], ['age', 'Age']]
      .map(function (o) { return '<option value="' + o[0] + '"' + (S.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    return '<div class="wrap">' +
      '<header class="top"><div class="brand"><span class="radar" aria-hidden="true"></span><div>Token Radar<small>PRE-TOKEN PROTOCOL RADAR</small></div></div>' +
      '<div class="meta"><span>Snapshot <b>' + esc(D.as_of) + '</b></span><span class="dot">·</span><span>DefiLlama protocol index</span><span class="dot">·</span><span>Model <b>' + esc(D.model_version) + '</b></span></div></header>' +
      '<section class="hero"><div><h1>' + D.watchlist_size + ' watchlist protocols, ranked by implied value</h1>' +
      '<p class="lede">The watchlist names <b>' + D.watchlist_size + ' pre-token protocols</b> the house tracks. The early radar adds <b>' + D.early_size + ' more rankable pre-token protocols</b> outside the watchlist — including 20 above the $' + Math.round(FLOOR / 1e6) + 'M TVL floor. Implied value is a model, not a promise.</p></div>' +
      '<div class="stats">' +
      '<div class="stat"><span>Watchlist covered</span><b>' + D.watchlist_size + ' / ' + D.watchlist_size + '</b></div>' +
      '<div class="stat"><span>Pre-token rows scored</span><b>' + D.board_size + '</b></div>' +
      '<div class="stat"><span>Early radar rows</span><b>' + D.early_size + '</b></div>' +
      '<div class="stat"><span>Live-token set aside</span><b>' + D.live_size + '</b></div>' +
      '</div></section>' +
      '<div class="presets" role="group" aria-label="One-click views">' +
      presetBtn('watchlist', '\u2605 Watchlist Top ' + D.watchlist_size, S.status === 'watchlist') +
      presetBtn('top-value', 'Highest implied value', S.status === 'pretoken' && S.sort === 'implied') +
      presetBtn('growth', 'Fastest growing (7d)', S.sort === 'growth') +
      presetBtn('tvl', 'Largest TVL', S.sort === 'tvl') +
      presetBtn('live', 'Live-token set', S.status === 'live') +
      '<button type="button" class="chip ghost" data-action="reset">Clear all</button></div>' +
      '<div class="controls">' +
      '<div class="field"><label for="q">Search</label><input type="search" id="q" placeholder="Name, category or chain…" value="' + esc(S.q) + '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="cat">Category</label><select id="cat" aria-label="Filter by category"><option value="all">All categories</option>' + cats.map(function (c) { return opt(c, S.cat); }).join('') + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain" aria-label="Filter by chain"><option value="all">All chains</option>' + chains.map(function (c) { return opt(c, S.chain); }).join('') + '</select></div>' +
      '<div class="field"><label>Token status</label><div class="seg" role="group" aria-label="Token status">' +
      statusBtn('all', 'All') + statusBtn('pretoken', 'Pre-token') + statusBtn('watchlist', 'Watchlist') + statusBtn('live', 'Live token') + '</div></div>' +
      '<div class="field"><label for="sort">Sort by</label><select id="sort" aria-label="Sort by">' + sortOpts + '</select></div>' +
      '<button type="button" class="dir" data-action="dir" aria-label="Toggle sort direction">' + (S.dir < 0 ? '\u2193 desc' : '\u2191 asc') + '</button>' +
      '<span class="count" id="count"></span></div>' +
      '<div class="panel" id="tblwrap"></div>' +
      methodHtml() +
      '<p class="foot">Token Radar · sealed snapshot ' + esc(D.as_of) + ' · model ' + esc(D.model_version) + ' · static page, no network requests.</p></div>';
  }
  function refreshTable() {
    var w = document.getElementById('tblwrap');
    if (w) w.innerHTML = tableHtml();
    var c = document.getElementById('count');
    if (c) c.innerHTML = '<b>' + visible().length + '</b> rows shown';
  }

  // ---- detail ----------------------------------------------------------------
  function detailHtml() {
    var r = null, live = null;
    D.rows.forEach(function (x) { if (x.slug === S.slug) r = x; });
    if (!r) D.live.forEach(function (x) { if (x.slug === S.slug) live = x; });
    if (!r && !live) {
      return '<div class="wrap"><button type="button" class="back" data-action="back">\u2190 Back to the board</button>' +
        '<div class="panel empty"><h2>Unknown protocol</h2><p>No row with slug \u201c' + esc(S.slug) + '\u201d is in this snapshot.</p></div></div>';
    }
    if (live) r = liveAsRow(live);
    var chains = (r.chains && r.chains.length) ? r.chains.join(', ') : '—';
    var badge = r.live ? '<span class="badge live">live token — already trades</span>' : '<span class="badge pre">no token on record</span>';
    var facts = '<dl class="kv">' +
      kv('Rank', r.rank === null ? '—' : '#' + r.rank + ' of ' + D.board_size) +
      kv('Slug', r.slug, 1) + kv('Category', r.category || 'Other', 1) +
      kv('Chains', chains, 1) + kv('TVL', fmtUsd(r.tvl_usd)) +
      kv('7-day change', fmtPct(r.change_7d)) +
      kv('Market cap', r.live ? fmtUsd(r.mcap_usd) : 'none on record') +
      kv('First listed', r.listed_at || 'unknown') + kv('Age', fmtAge(r.age_days)) +
      kv('Token status', r.live ? 'Live token' : 'Pre-token') + '</dl>';
    var body = '';
    if (r.live) {
      body = '<div class="card"><h2>Why there is no implied value here</h2>' +
        '<p class="mut">This protocol already trades, so the market has priced it: market cap ' + fmtUsd(r.mcap_usd) + ' against ' + fmtUsd(r.tvl_usd) + ' of TVL. ' +
        'The radar ranks pre-token protocols only, and sets live-token protocols aside instead of scoring them.</p></div>';
    } else {
      var c = recompute(r);
      var match = c.implied === r.implied_value_usd;
      body = '<div class="card"><h2>Valuation breakdown</h2><div class="breakdown">' +
        brow('TVL', fmtUsd(r.tvl_usd)) +
        brow('Category multiplier — ' + (r.category || 'Other'), '\u00d7 ' + c.cat.toFixed(4) + '  \u00b7  stored ' + r.category_multiplier) +
        brow('Size multiplier', '\u00d7 ' + c.size.toFixed(4) + '  \u00b7  stored ' + r.size_multiplier) +
        brow('7-day change (clamped ' + M.growth_floor + '%…+' + M.growth_cap + '%)', fmtPct(c.growth)) +
        brow('Growth multiplier', '\u00d7 ' + c.gm.toFixed(4) + '  \u00b7  stored ' + r.growth_multiplier) +
        brow('Age used by the model', (r.age_days === null ? M.unknown_age_days + 'd (unknown)' : fmtAge(r.age_days))) +
        brow('Maturity multiplier', '\u00d7 ' + c.mm.toFixed(4) + '  \u00b7  stored ' + r.maturity_multiplier) +
        brow('Chains (' + (r.chains || []).length + ')', '\u00d7 ' + c.chain.toFixed(4) + '  \u00b7  stored ' + r.chain_multiplier) +
        brow('Implied value', fmtUsd(r.implied_value_usd), 1) +
        '</div><p class="check">Recomputed in this page: <b>' + fmtUsd(c.implied) + '</b> — ' +
        (match ? 'matches the board figure.' : 'differs from the board figure; the data would be stale.') + '</p></div>';
      var steps = (r.farm_steps || []).map(function (s) {
        var p = splitStep(s);
        var cost = (p.cost || p.time) ? '<div class="cost">Cost: ' + esc(p.cost) + (p.time ? ' \u00b7 Time: ' + esc(p.time) : '') + '</div>' : '';
        return '<li><div><b>' + esc(p.text) + '</b>' + cost + '</div></li>';
      }).join('');
      body += '<div class="card farm"><h2>Farm plan — ' + (r.farm_steps || []).length + ' steps</h2><ol class="steps">' + steps + '</ol>' +
        '<p class="check">The board\u2019s own farm plan for this protocol, derived from its category, chain, TVL and age — not a hand-written list. ' +
        'Never pay to claim, and never send funds to an address the protocol itself does not publish.</p></div>';
    }
    return '<div class="wrap"><button type="button" class="back" data-action="back">\u2190 Back to the board</button>' +
      '<div class="detail-head"><div class="crumb">Token Radar ' + (r.rank ? '· <b>Rank #' + r.rank + '</b>' : '') + '</div>' +
      '<h1>' + esc(r.name) + '</h1><p class="sub">' + esc(r.category || 'Other') + ' on ' + esc(chains) + ' · ' + badge + '</p></div>' +
      '<div class="detail-grid"><div class="card"><h2>All fields</h2>' + facts + '</div>' + body + '</div>' +
      '<p class="note warn">Implied value is this project\u2019s own estimate, not a price and not a prediction that a token will launch. \u201cNo token\u201d means only that the snapshot records no market cap, no CoinGecko id and no symbol.</p></div>';
  }
  function kv(k, v, plain) { return '<dt>' + esc(k) + '</dt><dd' + (plain ? ' class="l"' : '') + '>' + esc(v) + '</dd>'; }
  function brow(k, v, total) { return '<div class="brow' + (total ? ' total' : '') + '"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>'; }

  // ---- render / events ---------------------------------------------------------
  function render() {
    root.setAttribute('aria-busy', 'false');
    root.innerHTML = S.view === 'detail' ? detailHtml() : boardHtml();
    if (S.view === 'board') refreshTable();
    if (S.view === 'detail') window.scrollTo(0, 0);
  }
  function applyPreset(v) {
    if (v === 'watchlist') { S.status = 'watchlist'; S.sort = 'implied'; S.dir = -1; history.replaceState(null, '', '#filter=watchlist'); lastBoardHash = 'filter=watchlist'; }
    else if (v === 'top-value') { S.status = 'pretoken'; S.sort = 'implied'; S.dir = -1; history.replaceState(null, '', '#filter=top-value'); lastBoardHash = 'filter=top-value'; }
    else if (v === 'growth') { S.status = 'pretoken'; S.sort = 'growth'; S.dir = -1; history.replaceState(null, '', '#filter=growth'); lastBoardHash = 'filter=growth'; }
    else if (v === 'tvl') { S.status = 'pretoken'; S.sort = 'tvl'; S.dir = -1; history.replaceState(null, '', '#filter=tvl'); lastBoardHash = 'filter=tvl'; }
    else if (v === 'live') { S.status = 'live'; S.sort = 'implied'; S.dir = -1; syncHash(); }
    render();
  }
  function resetAll() {
    S.q = ''; S.cat = 'all'; S.chain = 'all'; S.status = 'pretoken'; S.sort = 'implied'; S.dir = -1;
    syncHash(); render();
  }
  root.addEventListener('click', function (e) {
    var t = e.target.closest('[data-action]');
    if (!t) return;
    var a = t.dataset.action;
    if (a === 'row') openDetail(t.dataset.slug);
    else if (a === 'back') closeDetail();
    else if (a === 'preset') applyPreset(t.dataset.v);
    else if (a === 'reset') resetAll();
    else if (a === 'status') { S.status = t.dataset.v; syncHash(); render(); }
    else if (a === 'sort') {
      var k = t.dataset.key;
      if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = -1; }
      syncHash(); refreshTable();
      var d = document.querySelector('.dir'); if (d) d.textContent = S.dir < 0 ? '\u2193 desc' : '\u2191 asc';
    }
    else if (a === 'dir') { S.dir = -S.dir; syncHash(); refreshTable(); t.textContent = S.dir < 0 ? '\u2193 desc' : '\u2191 asc'; }
  });
  root.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-action="row"]')) {
      e.preventDefault(); openDetail(e.target.dataset.slug);
    }
  });
  root.addEventListener('input', function (e) {
    if (e.target.id === 'q') { S.q = e.target.value; syncHash(); refreshTable(); }
  });
  root.addEventListener('change', function (e) {
    if (e.target.id === 'cat') { S.cat = e.target.value; syncHash(); refreshTable(); }
    else if (e.target.id === 'chain') { S.chain = e.target.value; syncHash(); refreshTable(); }
    else if (e.target.id === 'sort') { S.sort = e.target.value; S.dir = -1; syncHash(); refreshTable(); }
  });
  window.addEventListener('hashchange', function () { readHash(); render(); });

  readHash();
  render();
})();
