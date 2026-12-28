const $ = id => document.getElementById(id);
const GENRES = { act: 'Action', ani: 'Animation', cmy: 'Comedy', crm: 'Crime', doc: 'Documentary', drm: 'Drama', fml: 'Family', fnt: 'Fantasy', hrr: 'Horror', hst: 'History', msc: 'Music', rly: 'Reality', rma: 'Romance', scf: 'Sci-fi', spt: 'Sport', trl: 'Thriller', war: 'War', wsn: 'Western' };
const KINDS = { stream: 'Subscription', free: 'Free', rent: 'Rent', buy: 'Buy' };
const HEADINGS = {
  month: ['New this month', 'First watchable at home in the last 30 days'],
  year: ['New this year', 'First watchable at home in the last 12 months'],
  top: ['Best of all time', 'The highest-rated titles you can watch today'],
  fav: ['Your favorites', 'Saved to watch later'],
};
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3C5.500 15.800 3 12.500 3 9a4.700 4.700 0 0 1 9-2 4.700 4.700 0 0 1 9 2c0 3.500-2.500 6.800-9 11.300z"/></svg>';
const COUNTRIES = { BE: 'Belgium', NL: 'Netherlands', GB: 'United Kingdom', US: 'United States' };
const PAGE = 30;

// Storage can be unavailable (private mode) or hold anything; never let it break the app.
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

const DEFAULTS = { type: 'all', genre: 'all', sort: 'imdb', access: 'any', country: 'ALL', platforms: [] };
const state = { tab: 'month', ...DEFAULTS, ...load('rtw-settings-2', {}) };
const favs = load('rtw-favorites', {});
let query = '';
let items = [], byId = new Map(), shown = PAGE, request = 0, loadError = false;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const poster = (id, size) => `https://images.justwatch.com/poster/${encodeURIComponent(id)}/s${size}/cover.webp`;
const icon = p => `<img src="https://images.justwatch.com/icon/${encodeURIComponent(p.i)}/s100/icon.webp" alt="" loading="lazy">`;
const day = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Unknown';
const daysAgo = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

// For the combined score, titles with few votes are pulled towards an average.
function weighted(i, raw) {
  const m = state.tab === 'top' ? 25000 : 3000;
  return (i.votes * raw + m * 65) / (i.votes + m);
}
const overall = i => i.rt == null ? i.imdb * 10 : (i.imdb * 10 + i.rt) / 2;
const SORTS = {
  score: (a, b) => weighted(b, overall(b)) - weighted(a, overall(a)),
  imdb: (a, b) => b.imdb - a.imdb || b.votes - a.votes,
  rt: (a, b) => (b.rt ?? -1) - (a.rt ?? -1) || b.votes - a.votes,
  date: (a, b) => state.tab === 'top' ? (b.released || '').localeCompare(a.released || '') : b.date.localeCompare(a.date),
};

const allows = p => state.access === 'any' || p.k.some(k => (state.access === 'buy') === (k === 'rent' || k === 'buy'));
const picked = p => !state.platforms.length || state.platforms.includes(p.n);

// A search looks through every list at once, so it acts as a view of its own.
const view = () => query ? 'search' : state.tab;
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const texts = new WeakMap();
function textOf(i) {
  if (!texts.has(i)) {
    const parts = [i.title, i.year, i.t, i.about, ...i.genres.map(g => GENRES[g]), ...i.on.map(p => p.n)].filter(Boolean).join('\n');
    texts.set(i, plain(parts));
  }
  return texts.get(i);
}
const words = () => plain(query).split(/\s+/);

const wanted = i => (state.type === 'all' || i.t === state.type) && (state.genre === 'all' || i.genres.includes(state.genre));

function inTab() {
  if (query) {
    const saved = Object.values(favs).map(f => f.item).filter(i => !byId.has(i.id));
    return [...items, ...saved].filter(i => words().every(w => textOf(i).includes(w)));
  }
  if (state.tab === 'fav') return Object.values(favs).sort((a, b) => b.added - a.added).map(f => byId.get(f.item.id) || f.item);
  if (state.tab === 'top') return items.filter(i => i.top);
  const from = daysAgo(state.tab === 'month' ? 30 : 365);
  return items.filter(i => i.new && i.date >= from);
}

function filtered() {
  // Favorites always show in full: a filter hiding a saved title looks like lost data.
  if (view() === 'fav') return inTab();
  return inTab()
    .filter(i => wanted(i) && i.on.some(p => allows(p) && picked(p)))
    .sort(SORTS[state.sort] || SORTS.imdb);
}

const scores = i => `<div class="scores"><span class="imdb"><b>${i.imdb.toFixed(1)}</b> IMDb</span>${
  i.rt == null ? '' : `<span class="${i.rt >= 60 ? 'fresh' : 'rotten'}"><b>${i.rt}%</b> Rotten Tomatoes</span>`}</div>`;

function meta(i) {
  const old = view() === 'top' || !i.new;
  const kind = i.t === 'movie' ? 'Movie' : i.season && !old ? `Series, season ${i.season}` : 'Series';
  const when = old ? `released ${day(i.released)}` : `out ${day(i.date)}`;
  return `${kind} · ${when}`;
}

const heart = i => `<button class="heart" data-fav="${esc(i.id)}" aria-pressed="${!!favs[i.id]}" aria-label="Favorite: ${esc(i.title)}">${HEART}</button>`;

function card(i, n) {
  // Lead with the platforms the viewer filtered on.
  const match = i.on.filter(p => allows(p) && picked(p));
  const on = view() === 'fav' || !match.length ? i.on : match;
  const names = on.length > 2 ? `${on[0].n} and ${on.length - 1} more` : on.map(p => p.n).join(', ');
  return `<li class="card">
    <div class="cover"><img src="${poster(i.poster, 332)}" alt="" loading="lazy" width="104" height="148">${
      query || state.tab === 'fav' || state.sort === 'date' ? '' : `<span class="rank">${n}</span>`}</div>
    <div class="info">
      <h2><button class="open" data-open="${esc(i.id)}">${esc(i.title)}</button></h2>
      <p class="meta">${meta(i)}</p>${scores(i)}
      <p class="about">${esc(i.about)}</p>
      <div class="where">${on.slice(0, 3).map(icon).join('')}<span>${esc(names)}</span></div>
    </div>${heart(i)}</li>`;
}

function renderChips() {
  const counts = new Map();
  for (const i of inTab()) {
    if (!wanted(i)) continue;
    for (const p of i.on) if (allows(p)) {
      const c = counts.get(p.n) || { p, n: 0 };
      c.n++;
      counts.set(p.n, c);
    }
  }
  const top = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 16).map(c => c.p);
  // A selected platform stays visible even when it has nothing in this list.
  for (const n of state.platforms) if (!top.some(p => p.n === n)) {
    top.push(counts.get(n)?.p || items.flatMap(i => i.on).find(p => p.n === n) || { n });
  }
  top.sort((a, b) => state.platforms.includes(b.n) - state.platforms.includes(a.n));
  $('platforms').innerHTML = (state.platforms.length ? '<button class="clear" data-clear>Show all</button>' : '') +
    top.map(p => `<button data-p="${esc(p.n)}" aria-pressed="${state.platforms.includes(p.n)}">${p.i ? icon(p) : ''}${esc(p.n)}</button>`).join('');
}

function render() {
  const list = filtered();
  const isFav = view() === 'fav';
  $('heading').textContent = query ? `Results for “${query}”` : HEADINGS[state.tab][0];
  $('sub').textContent = query ? `${list.length} ${list.length === 1 ? 'title' : 'titles'} across all lists` : HEADINGS[state.tab][1];
  $('filters').hidden = isFav;
  $('reset').hidden = isFav || isDefault();
  $('country').value = state.country;
  $('genre').value = state.genre;
  $('sort').value = state.sort;
  $('access').value = state.access;
  for (const b of $('type').children) b.setAttribute('aria-pressed', b.dataset.v === state.type);
  for (const b of $('tabs').children) b.setAttribute('aria-current', b.dataset.v === view() ? 'page' : 'false');
  $('count').textContent = Object.keys(favs).length || '';
  renderChips();
  $('list').innerHTML = list.slice(0, shown).map((i, n) => card(i, n + 1)).join('');
  $('more').hidden = list.length <= shown;
  $('empty').hidden = list.length > 0;
  if (!list.length) {
    $('empty').innerHTML = isFav ? '<p>Tap the heart on any movie or series to save it here for later.</p>'
      : loadError ? '<p>The list could not be loaded. Check your connection and try again.</p><button data-retry>Try again</button>'
      : !items.length ? '<p>Loading…</p>'
      : `<p>Nothing matches ${query ? 'this search with the current' : 'these'} filters.</p><button data-reset>Reset search and filters</button>`;
  }
}

function update(changes) {
  Object.assign(state, changes);
  save('rtw-settings-2', state);
  shown = PAGE;
  render();
}

const isDefault = () => !query && Object.keys(DEFAULTS).every(k => String(state[k]) === String(DEFAULTS[k]));

// Back to the defaults for search, filters, sorting and country. Favorites stay.
function reset(changes = {}) {
  const reload = state.country !== DEFAULTS.country;
  query = $('search').value = '';
  update({ ...DEFAULTS, ...changes });
  if (reload) loadCountry();
  scrollTo(0, 0);
}

function openDetail(id) {
  const i = byId.get(id) || favs[id]?.item;
  if (!i) return;
  const facts = [i.genres.map(g => GENRES[g]).filter(Boolean).slice(0, 3).join(', '), i.mins && `${i.mins} min${i.t === 'series' ? ' per episode' : ''}`].filter(Boolean).join(' · ');
  $('detail').innerHTML = `
    <div class="top"><img src="${poster(i.poster, 332)}" alt="">
      <div><h2 id="d-title">${esc(i.title)}</h2>
        <p class="meta">${esc(facts)}</p>${scores(i)}
        <p class="meta">Released ${day(i.released)}</p>
        ${i.new ? `<p class="meta">${i.season ? `Season ${i.season} at` : 'At'} home since ${day(i.date)}</p>` : ''}</div></div>
    <p class="full">${esc(i.about)}</p>
    <h3>Where to watch${i.season ? ` season ${i.season}` : ''}</h3>
    <ul class="offers">${i.on.map(p => `<li><a href="${esc(p.u)}" target="_blank" rel="noopener noreferrer">${icon(p)}
      <span>${esc(p.n)}<small>${p.k.map(k => KINDS[k]).join(', ')}${p.via ? `, via ${esc(p.via)}` : ''}${p.c ? `<br>${p.c.map(c => COUNTRIES[c]).join(', ')}` : ''}</small></span><span class="go">Open</span></a></li>`).join('')}</ul>
    <div class="links">${i.imdbId ? `<a href="https://www.imdb.com/title/${encodeURIComponent(i.imdbId)}/" target="_blank" rel="noopener noreferrer">IMDb page</a>` : ''}
      <a href="https://www.rottentomatoes.com/search?search=${encodeURIComponent(i.title)}" target="_blank" rel="noopener noreferrer">Find on Rotten Tomatoes</a></div>
    <div class="actions"><button data-close>Close</button><button class="save" data-fav="${esc(i.id)}">${favs[i.id] ? 'Remove favorite' : 'Add to favorites'}</button></div>`;
  if (!$('detail').open) $('detail').showModal();
  $('detail').scrollTop = 0;
}

function toggleFav(id) {
  const before = favs[id];
  if (before) delete favs[id];
  // Keep a copy, so the favorite survives when the title leaves the lists.
  else favs[id] = { added: Date.now(), item: byId.get(id) };
  if (!save('rtw-favorites', favs)) {
    if (before) favs[id] = before; else delete favs[id];
    alert('This browser does not allow saving favorites. Try turning off private browsing.');
  }
  $('count').textContent = Object.keys(favs).length || '';
  if (view() === 'fav') return render();
  for (const b of document.querySelectorAll('.heart')) if (b.dataset.fav === id) b.setAttribute('aria-pressed', !!favs[id]);
}

async function loadCountry() {
  const mine = ++request;
  items = []; byId = new Map(); loadError = false;
  $('updated').textContent = '';
  render();
  try {
    const res = await fetch(`data/${state.country}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    if (mine !== request) return;
    items = data.items;
    byId = new Map(items.map(i => [i.id, i]));
    $('updated').textContent = `Updated ${day(data.updated.slice(0, 10))}.${state.country === 'ALL' ? ` Global combines ${Object.values(COUNTRIES).join(', ')}.` : ''}`;
  } catch {
    if (mine !== request) return;
    loadError = true;
  }
  render();
}

document.addEventListener('click', e => {
  if (e.target === $('detail')) return $('detail').close();
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (b.parentElement === $('tabs')) { query = $('search').value = ''; update({ tab: d.v }); scrollTo(0, 0); }
  else if (b.parentElement === $('type')) update({ type: d.v });
  else if ('p' in d) {
    update({ platforms: state.platforms.includes(d.p) ? state.platforms.filter(n => n !== d.p) : [...state.platforms, d.p] });
    $('platforms').scrollLeft = 0;
  }
  else if ('clear' in d) update({ platforms: [] });
  else if (b === $('home')) reset({ tab: 'month' });
  else if ('reset' in d) reset();
  else if ('retry' in d) loadCountry();
  else if ('fav' in d) { toggleFav(d.fav); if (b.closest('dialog')) $('detail').close(); }
  else if ('open' in d) openDetail(d.open);
  else if ('close' in d) $('detail').close();
  else if (b === $('more')) { shown += PAGE; render(); }
});
for (const [code, name] of Object.entries(GENRES).sort((a, b) => a[1].localeCompare(b[1]))) $('genre').add(new Option(name, code));
$('search').oninput = e => { query = e.target.value.trim(); shown = PAGE; render(); scrollTo(0, 0); };
$('search').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('genre').onchange = e => update({ genre: e.target.value });
$('sort').onchange = e => update({ sort: e.target.value });
$('access').onchange = e => update({ access: e.target.value });
$('country').onchange = e => { update({ country: e.target.value, platforms: [] }); loadCountry(); };

loadCountry();
