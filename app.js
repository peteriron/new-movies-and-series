import qrcode from './vendor/qrcode.js';

const $ = id => document.getElementById(id);
const GENRES = { act: 'Action', ani: 'Animation', cmy: 'Comedy', crm: 'Crime', doc: 'Documentary', drm: 'Drama', fml: 'Family', fnt: 'Fantasy', hrr: 'Horror', hst: 'History', msc: 'Music', rly: 'Reality', rma: 'Romance', scf: 'Sci-fi', spt: 'Sport', trl: 'Thriller', war: 'War', wsn: 'Western' };
const KINDS = { stream: 'Subscription', free: 'Free', rent: 'Rent', buy: 'Buy' };
const HEADINGS = {
  month: ['New this month', 'Last 30 days'],
  year: ['New this year', 'Last 12 months'],
  top: ['Best of all time', 'Watchable today'],
  fav: ['Your favorites', 'Saved to watch later'],
  shared: ['Favorites from a friend'],
};
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3C5.500 15.800 3 12.500 3 9a4.700 4.700 0 0 1 9-2 4.700 4.700 0 0 1 9 2c0 3.500-2.500 6.800-9 11.300z"/></svg>';
const COUNTRIES = { BE: 'Belgium', NL: 'Netherlands', GB: 'United Kingdom', US: 'United States' };
const PAGE = 30;
// More titles than this makes the QR code too dense to scan easily.
const MAX_SHARED = 100;

// Storage can be unavailable (private mode) or hold anything; never let it break the app.
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

const DEFAULTS = { type: 'all', genre: 'all', sort: 'imdb', access: 'any', country: 'ALL', platforms: [] };
const state = { tab: 'month', ...DEFAULTS, ...load('rtw-settings-2', {}) };
const favs = load('rtw-favorites', {});
let query = '';
let shared = null; // favorites opened from a friend's link: { items, missing, status }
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
const view = () => query ? 'search' : shared ? 'shared' : state.tab;
const find = id => byId.get(id) || favs[id]?.item || shared?.items.find(i => i.id === id);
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
  if (shared) return shared.items;
  if (state.tab === 'fav') return Object.values(favs).sort((a, b) => b.added - a.added).map(f => byId.get(f.item.id) || f.item);
  if (state.tab === 'top') return items.filter(i => i.top);
  const from = daysAgo(state.tab === 'month' ? 30 : 365);
  return items.filter(i => i.new && i.date >= from);
}

function filtered() {
  // Favorites always show in full: a filter hiding a saved title looks like lost data.
  if (view() === 'fav' || view() === 'shared') return inTab();
  return inTab()
    .filter(i => wanted(i) && i.on.some(p => allows(p) && picked(p)))
    .sort(SORTS[state.sort] || SORTS.imdb);
}

const TOMATO = '<svg class="tomato" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="14" r="9" fill="#e5533d"/><path d="M12 7L6.500 5.500 10.500 4 12 1.500 13.500 4l4 1.500z" fill="#6fbf73"/></svg>';
const scores = (i, full) => `<div class="scores"><span class="imdb"><b>${i.imdb.toFixed(1)}</b> IMDb</span>${
  i.rt == null ? '' : `<span class="${i.rt >= 60 ? 'fresh' : 'rotten'}"><b>${i.rt}%</b> ${full ? 'Rotten Tomatoes' : `${TOMATO}<span class="sr">Rotten Tomatoes</span>`}</span>`}</div>`;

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
  const on = view() === 'fav' || view() === 'shared' || !match.length ? i.on : match;
  const names = on.length > 2 ? `${on[0].n} and ${on.length - 1} more` : on.map(p => p.n).join(', ');
  return `<li class="card">
    <div class="cover"><img src="${poster(i.poster, 332)}" alt="" loading="lazy" width="104" height="148">${
      ['search', 'fav', 'shared'].includes(view()) || state.sort === 'date' ? '' : `<span class="rank">${n}</span>`}</div>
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
  $('platforms').innerHTML = (state.platforms.length ? '<button data-clear aria-label="Show all platforms" title="Show all platforms"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : '') +
    top.map(p => `<button data-p="${esc(p.n)}" aria-pressed="${state.platforms.includes(p.n)}" aria-label="${esc(p.n)}" title="${esc(p.n)}"${p.i ? `${/Store$/.test(p.n) ? ' class="store"' : ''}>${icon(p)}` : ` class="text">${esc(p.n)}`}</button>`).join('');
  $('platforms').classList.toggle('some', state.platforms.length > 0);
}

function render() {
  const list = filtered();
  const isFav = view() === 'fav';
  const isShared = view() === 'shared';
  $('country').value = state.country;
  $('genre').value = state.genre;
  $('sort').value = state.sort;
  $('access').value = state.access;
  $('code').textContent = state.country === 'ALL' ? '' : state.country;
  for (const k of ['country', 'genre', 'sort', 'access']) $(k).closest('.pick').classList.toggle('on', state[k] !== DEFAULTS[k]);
  // The filter icons do not show their value, so the line next to the heading does.
  const label = k => $(k).selectedOptions[0]?.text;
  const chosen = [
    state.genre !== 'all' && label('genre'), ...state.platforms,
    state.access !== 'any' && label('access'), state.sort !== 'imdb' && `by ${label('sort')}`,
  ].filter(Boolean).join(', ');
  $('heading').textContent = query ? `Results for “${query}”` : HEADINGS[view()][0];
  $('sub').textContent = query ? `${list.length} ${list.length === 1 ? 'title' : 'titles'}${chosen && ` · ${chosen}`}` : isShared ? sharedNote() : !isFav && chosen || HEADINGS[state.tab][1];
  $('filters').hidden = isFav || isShared;
  $('reset').hidden = isFav || isShared || isDefault();
  $('qr').hidden = $('about').hidden = !isFav;
  $('addall').hidden = !isShared || list.every(i => favs[i.id]);
  for (const b of $('type').children) b.setAttribute('aria-pressed', b.dataset.v === state.type);
  for (const b of $('tabs').children) b.setAttribute('aria-current', b.dataset.v === view() ? 'page' : 'false');
  $('count').textContent = Object.keys(favs).length || '';
  renderChips();
  $('list').innerHTML = list.slice(0, shown).map((i, n) => card(i, n + 1)).join('');
  $('more').hidden = list.length <= shown;
  $('empty').hidden = list.length > 0;
  if (!list.length) {
    $('empty').innerHTML = isShared ? {
      loading: '<p>Loading…</p>',
      error: '<p>The shared favorites could not be loaded. Check your connection and try again.</p><button data-retry>Try again</button>',
      done: '<p>None of the shared titles is listed anymore.</p>',
    }[shared.status]
      : isFav ? '<p>Tap the heart on any movie or series to save it here for later.</p>'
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
  closeShared();
  const reload = state.country !== DEFAULTS.country;
  query = $('search').value = '';
  update({ ...DEFAULTS, ...changes });
  if (reload) loadCountry();
  scrollTo(0, 0);
}

function openDetail(id) {
  const i = find(id);
  if (!i) return;
  const facts = [i.genres.map(g => GENRES[g]).filter(Boolean).slice(0, 3).join(', '), i.mins && `${i.mins} min${i.t === 'series' ? ' per episode' : ''}`].filter(Boolean).join(' · ');
  $('detail').innerHTML = `
    <div class="top"><img src="${poster(i.poster, 332)}" alt="">
      <div><h2 id="d-title">${esc(i.title)}</h2>
        <p class="meta">${esc(facts)}</p>${scores(i, true)}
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
  const item = find(id);
  if (before) delete favs[id];
  // Keep a copy, so the favorite survives when the title leaves the lists.
  else favs[id] = { added: Date.now(), item };
  if (!save('rtw-favorites', favs)) {
    if (before) favs[id] = before; else delete favs[id];
    alert('This browser does not allow saving favorites. Try turning off private browsing.');
  }
  $('count').textContent = Object.keys(favs).length || '';
  if (view() === 'fav' || view() === 'shared') return render();
  for (const b of document.querySelectorAll('.heart')) if (b.dataset.fav === id) b.setAttribute('aria-pressed', !!favs[id]);
}

// Shared links look like #f=M1qirfS4x&c=BE: M or S for movie or series, then the
// title number in base 36. The part after # is never sent to a server.
const encodeId = id => (id[1] === 'm' ? 'M' : 'S') + Number(id.slice(2)).toString(36);
const decodeId = ([, kind, n]) => (kind === 'M' ? 'tm' : 'ts') + parseInt(n, 36);

function shareLink() {
  const saved = Object.entries(favs).sort((a, b) => b[1].added - a[1].added).slice(0, MAX_SHARED);
  const hash = saved.map(([id]) => encodeId(id)).join('');
  const url = location.origin + location.pathname;
  return !hash ? url : `${url}#f=${hash}${state.country === 'ALL' ? '' : `&c=${state.country}`}`;
}

function openQr() {
  const total = Object.keys(favs).length;
  const code = qrcode(0, 'L');
  code.addData(shareLink());
  code.make();
  const size = code.getModuleCount();
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  const what = !total ? 'You have no favorites yet, so this code only opens the app.'
    : total > MAX_SHARED ? `This code opens the app with your ${MAX_SHARED} most recent favorites.`
    : `This code opens the app with your ${total === 1 ? 'favorite' : `${total} favorites`}.`;
  $('detail').innerHTML = `
    <div class="top"><h2 id="d-title">Let a friend scan this</h2></div>
    <p class="meta">${what}</p>
    <svg class="qr" viewBox="-4 -4 ${size + 8} ${size + 8}" width="400" height="400" role="img" aria-label="QR code" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${size + 8}" height="${size + 8}" fill="#fff"/><path d="${path}" fill="#000"/></svg>
    <div class="actions"><button data-close>Close</button><button class="save" data-link>${navigator.share ? 'Send link' : 'Copy link'}</button></div>`;
  $('detail').showModal();
  $('detail').scrollTop = 0;
}

async function sendLink(button) {
  const url = shareLink();
  try {
    if (navigator.share) await navigator.share({ title: 'Ready to Watch', url });
    else { await navigator.clipboard.writeText(url); button.textContent = 'Link copied'; }
  } catch (err) {
    if (err.name !== 'AbortError') prompt('Copy this link:', url);
  }
}

function sharedNote() {
  if (shared.status !== 'done') return '';
  const n = shared.items.length;
  return `${n} ${n === 1 ? 'title' : 'titles'}. Tap a heart to save one.${shared.missing ? ` ${shared.missing} more no longer listed.` : ''}`;
}

function closeShared() {
  if (!shared) return;
  shared = null;
  history.replaceState(null, '', location.pathname + location.search);
}

async function loadShared() {
  const params = new URLSearchParams(location.hash.slice(1));
  const ids = [...new Set([...(params.get('f') || '').matchAll(/([MS])([0-9a-z]{1,9})/g)].map(decodeId))].slice(0, MAX_SHARED);
  if (!ids.length) return;
  const mine = shared = { items: [], missing: 0, status: 'loading' };
  query = $('search').value = '';
  shown = PAGE;
  if ($('detail').open) $('detail').close();
  render();
  try {
    const found = new Map((await getData('ALL')).items.map(i => [i.id, i]));
    // Some titles are only listed in the sender's country.
    const from = params.get('c');
    if (Object.hasOwn(COUNTRIES, from) && ids.some(id => !found.has(id))) {
      for (const i of (await getData(from)).items) if (!found.has(i.id)) found.set(i.id, i);
    }
    mine.items = ids.map(id => found.get(id)).filter(Boolean);
    mine.missing = ids.length - mine.items.length;
    mine.status = 'done';
  } catch { mine.status = 'error'; }
  if (shared === mine) render();
}

function saveAll() {
  const added = shared.items.filter(i => !favs[i.id]);
  // Earlier titles get later times, which keeps the friend's order.
  added.forEach((item, n) => { favs[item.id] = { added: Date.now() - n, item }; });
  if (!save('rtw-favorites', favs)) {
    for (const i of added) delete favs[i.id];
    alert('This browser does not allow saving favorites. Try turning off private browsing.');
  }
  render();
}

// "dev" when running from source; scripts/build.mjs fills in the real version.
const VERSION = document.querySelector('meta[name=version]').content;
let latest = VERSION, dismissed = '', lastCheck = 0;

async function checkVersion() {
  lastCheck = Date.now();
  const res = await fetch(`version.json?t=${lastCheck}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(res.status);
  latest = (await res.json()).version;
  $('update').hidden = latest === VERSION || latest === dismissed;
  return latest !== VERSION;
}

// Quiet check when the app opens or comes back to the screen, at most every 5 minutes.
function autoCheck() {
  if (VERSION === 'dev' || document.hidden || Date.now() - lastCheck < 3e5) return;
  checkVersion().catch(() => {});
}

// Replaces the browser's cached copies with fresh ones, then restarts the app.
// Only touches this app's files: other sites on the same domain share its storage.
async function refreshApp(beforeReload = () => {}) {
  const page = await fetch(location.pathname, { cache: 'reload' });
  if (!page.ok) throw new Error(page.status);
  if (latest !== VERSION && !(await page.text()).includes(`content="${latest}"`)) throw new Error('not published yet');
  const files = [...document.querySelectorAll('script[src], link[href]')].map(e => e.src || e.href);
  await Promise.allSettled([...files, `data/${state.country}.json`, 'data/ALL.json'].map(f => fetch(f, { cache: 'reload' })));
  beforeReload();
  location.reload();
}

function openAbout() {
  $('detail').innerHTML = `
    <div class="top"><h2 id="d-title">About this app</h2></div>
    <p class="meta">Version ${esc(VERSION)}</p>
    <p class="full" id="about-status" role="status"></p>
    <div class="tool"><p>See if there is a newer version.</p><button data-check>Check for updates</button></div>
    <div class="tool"><p>Clear the cache, load the newest version and set search, filters, sorting and country back to default. Your favorites are kept.</p><button data-resetapp>Reset app</button></div>
    <div class="actions"><button data-close>Close</button></div>`;
  $('detail').showModal();
}

async function manualCheck(button) {
  button.disabled = true;
  $('about-status').textContent = 'Checking…';
  let text = '';
  try {
    dismissed = '';
    if (await checkVersion()) {
      button.textContent = 'Update now';
      delete button.dataset.check;
      button.dataset.update = '';
      text = 'A new version is available.';
    } else text = 'You have the newest version.';
  } catch { text = 'Could not check for updates. Check your connection and try again.'; }
  button.disabled = false;
  if ($('about-status')) $('about-status').textContent = text;
}

async function restart(button, beforeReload) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Loading…';
  try { await refreshApp(beforeReload); }
  catch (err) {
    button.disabled = false;
    button.textContent = label;
    const text = err.message === 'not published yet' ? 'The new version is still being published. Try again in a few minutes.'
      : 'The newest version could not be loaded. Check your connection and try again.';
    if ($('detail').open && $('about-status')) $('about-status').textContent = text;
    else alert(text);
  }
}

const resetApp = async button => {
  // Find out the newest version first, so an old copy is not mistaken for it.
  await checkVersion().catch(() => {});
  return restart(button, () => {
    localStorage.removeItem('rtw-settings-2');
    localStorage.removeItem('rtw-settings');
    closeShared();
  });
};

const cache = new Map();
function getData(country) {
  if (!cache.has(country)) {
    const data = fetch(`data/${country}.json`, { cache: 'no-cache' }).then(res => {
      if (!res.ok) throw new Error(res.status);
      return res.json();
    });
    data.catch(() => cache.delete(country));
    cache.set(country, data);
  }
  return cache.get(country);
}

async function loadCountry() {
  const mine = ++request;
  items = []; byId = new Map(); loadError = false;
  $('updated').textContent = '';
  render();
  try {
    const data = await getData(state.country);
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
  if (b.parentElement === $('tabs')) { query = $('search').value = ''; closeShared(); update({ tab: d.v }); scrollTo(0, 0); }
  else if (b.parentElement === $('type')) update({ type: d.v });
  else if ('p' in d) {
    update({ platforms: state.platforms.includes(d.p) ? state.platforms.filter(n => n !== d.p) : [...state.platforms, d.p] });
    $('platforms').scrollLeft = 0;
  }
  else if ('clear' in d) update({ platforms: [] });
  else if (b === $('home')) reset({ tab: 'month' });
  else if ('reset' in d) reset();
  else if ('retry' in d) { loadCountry(); loadShared(); }
  else if ('qr' in d) openQr();
  else if ('link' in d) sendLink(b);
  else if ('addall' in d) saveAll();
  else if (b === $('about')) openAbout();
  else if ('check' in d) manualCheck(b);
  else if ('update' in d) restart(b);
  else if ('later' in d) { dismissed = latest; $('update').hidden = true; }
  else if ('resetapp' in d) resetApp(b);
  else if ('fav' in d) { toggleFav(d.fav); if (b.closest('dialog')) $('detail').close(); }
  else if ('open' in d) openDetail(d.open);
  else if ('close' in d) $('detail').close();
  else if (b === $('more')) { shown += PAGE; render(); }
});
for (const [code, name] of Object.entries(GENRES).sort((a, b) => a[1].localeCompare(b[1]))) $('genre').firstElementChild.append(new Option(name, code));
$('search').oninput = e => { query = e.target.value.trim(); shown = PAGE; render(); scrollTo(0, 0); };
$('search').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('genre').onchange = e => update({ genre: e.target.value });
$('sort').onchange = e => update({ sort: e.target.value });
$('access').onchange = e => update({ access: e.target.value });
$('country').onchange = e => { update({ country: e.target.value, platforms: [] }); loadCountry(); };

loadCountry();
loadShared();
addEventListener('hashchange', loadShared);
autoCheck();
document.addEventListener('visibilitychange', autoCheck);
setInterval(autoCheck, 18e5);
