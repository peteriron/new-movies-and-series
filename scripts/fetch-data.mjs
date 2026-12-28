// Builds data/<COUNTRY>.json: titles that can be watched at home right now.
// Source: JustWatch's public but undocumented GraphQL endpoint (non-commercial use only).
// No API key or npm packages needed. Run: node scripts/fetch-data.mjs [BE NL ...]
import { writeFile, mkdir } from 'node:fs/promises';

const COUNTRIES = process.argv.length > 2 ? process.argv.slice(2) : ['BE', 'NL', 'GB', 'US'];
const OUT = new URL('../data/', import.meta.url);
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const YEAR = NOW.getUTCFullYear();
const YEAR_AGO = new Date(NOW - 366 * 864e5).toISOString().slice(0, 10);
const PAGE = 50;

const OFFERS = `offers(country: $country, platform: WEB) {
  monetizationType standardWebURL availableFromTime dateCreated
  package { clearName icon } }`;
const QUERY = `query Titles($country: Country!, $first: Int!, $after: String, $filter: TitleFilter, $sort: PopularTitlesSorting!) {
  popularTitles(country: $country, first: $first, after: $after, filter: $filter, sortBy: $sort) {
    pageInfo { hasNextPage endCursor }
    edges { node {
      id objectType
      content(country: $country, language: "en") {
        title fullPath originalReleaseYear originalReleaseDate shortDescription posterUrl runtime
        genres { shortName } externalIds { imdbId }
        scoring { imdbScore imdbVotes tomatoMeter }
      }
      ${OFFERS}
      ... on Show { seasons(sortDirection: DESC) {
        content(country: $country, language: "en") { seasonNumber originalReleaseDate }
        ${OFFERS}
      } }
    } }
  } }`;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function request(variables, attempt = 1) {
  try {
    const res = await fetch('https://apis.justwatch.com/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.errors) throw new Error(JSON.stringify(json.errors).slice(0, 400));
    return json.data.popularTitles;
  } catch (err) {
    if (attempt >= 3) throw err;
    await sleep(3000 * attempt);
    return request(variables, attempt + 1);
  }
}

async function collect(country, filter, sort, max) {
  const nodes = [];
  let after = '';
  while (nodes.length < max) {
    const page = await request({ country, first: PAGE, after, filter, sort });
    nodes.push(...page.edges.map(e => e.node));
    if (!page.pageInfo.hasNextPage) break;
    after = page.pageInfo.endCursor;
    await sleep(300);
  }
  return nodes;
}

const KIND = { FLATRATE: 'stream', FLATRATE_AND_BUY: 'stream', ADS: 'free', FREE: 'free', RENT: 'rent', BUY: 'buy' };

// Ad tiers and add-on channels are the same service to a viewer.
const platformName = name => name
  .replace(/\s+(Standard|Basic)?\s*with Ads$/i, '')
  .replace(/^Amazon Prime Video$/, 'Prime Video')
  .replace(/^Amazon Video$/, 'Amazon Video Store')
  .trim();
const CHANNEL = /\s+(Amazon|Apple TV) Channel$/;

const offerDate = o => (o.availableFromTime || o.dateCreated || '').slice(0, 10);

// Keeps only offers that work today: no cinema tickets, no pre-orders.
const watchable = offers => (offers || []).filter(o =>
  KIND[o.monetizationType] && /^https:\/\//.test(o.standardWebURL || '') &&
  !(o.availableFromTime && new Date(o.availableFromTime) > NOW));

// The day a title could first be watched at home, never before its own release.
function homeDate(release, offers) {
  const first = offers.map(offerDate).filter(Boolean).sort()[0];
  if (!release) return first || null;
  return first && first > release ? first : release;
}

function platforms(offers) {
  const map = new Map();
  // Direct offers first, so an add-on channel only shows when there is no direct one.
  const isChannel = o => CHANNEL.test(o.package.clearName);
  for (const o of [...offers].sort((a, b) => isChannel(a) - isChannel(b))) {
    const via = o.package.clearName.match(CHANNEL)?.[1].replace('Amazon', 'Prime Video');
    const n = platformName(o.package.clearName.replace(CHANNEL, ''));
    if (via && map.has(n) && !map.get(n).via) continue;
    const p = map.get(n) || { n, via, i: (o.package.icon || '').split('/')[2] || '', u: o.standardWebURL, k: [] };
    const kind = KIND[o.monetizationType];
    if (!p.k.includes(kind)) p.k.push(kind);
    map.set(n, p);
  }
  const order = p => (p.k.includes('stream') ? 0 : p.k.includes('free') ? 1 : 2);
  return [...map.values()].sort((a, b) => order(a) - order(b));
}

function convert(node) {
  const c = node.content;
  if (!c?.title || !c.posterUrl || !c.scoring?.imdbScore) return null;
  let offers = watchable(node.offers);
  let season = null;
  let date;
  let recent = c.originalReleaseYear >= YEAR - 1;
  if (node.objectType === 'SHOW') {
    const latest = (node.seasons || [])
      .map(s => ({ n: s.content?.seasonNumber, d: s.content?.originalReleaseDate, offers: watchable(s.offers) }))
      .filter(s => s.n > 0 && s.offers.length && !(s.d && s.d > TODAY))
      .sort((a, b) => b.n - a.n)[0];
    if (latest) {
      // Old seasons get re-listed all the time; only a recent season is news.
      if (latest.d) recent = Number(latest.d.slice(0, 4)) >= YEAR - 1;
      if (recent) {
        season = latest.n;
        offers = latest.offers;
        date = homeDate(latest.d, offers);
      }
    }
  }
  if (!offers.length) return null;
  date ??= homeDate(c.originalReleaseDate, offers);
  if (!date || date > TODAY || (c.originalReleaseDate && c.originalReleaseDate > TODAY)) return null;
  const about = c.shortDescription || '';
  return {
    id: node.id,
    t: node.objectType === 'SHOW' ? 'series' : 'movie',
    title: c.title,
    year: c.originalReleaseYear,
    released: c.originalReleaseDate,
    date,
    recent,
    season,
    about: about.length > 420 ? about.slice(0, 420).replace(/\s+\S*$/, '') + '…' : about,
    poster: c.posterUrl.split('/')[2],
    mins: c.runtime || null,
    genres: c.genres.map(g => g.shortName),
    imdb: c.scoring.imdbScore,
    votes: c.scoring.imdbVotes || 0,
    rt: c.scoring.tomatoMeter ?? null,
    imdbId: c.externalIds?.imdbId || null,
    jw: c.fullPath,
    on: platforms(offers),
  };
}

async function build(country) {
  const get = (type, extra, sort, max) => collect(country, { objectTypes: [type], ...extra }, sort, max);
  const recent = [
    ...await get('MOVIE', { releaseYear: { min: YEAR - 1 }, imdbVotes: { min: 300 } }, 'POPULAR', 600),
    // Series of any age: a new season counts as a new release.
    ...await get('SHOW', { imdbVotes: { min: 300 } }, 'POPULAR', 600),
  ];
  const top = [
    ...await get('MOVIE', { imdbVotes: { min: 50000 } }, 'IMDB_SCORE', 800),
    ...await get('SHOW', { imdbVotes: { min: 25000 } }, 'IMDB_SCORE', 400),
  ];
  const items = new Map();
  const add = (nodes, flag, keep) => {
    for (const node of nodes) {
      const item = convert(node);
      if (!item || !keep(item)) continue;
      items.set(item.id, { ...items.get(item.id), ...item, [flag]: 1 });
    }
  };
  // "New" means new: an old film arriving on another service does not qualify.
  add(recent, 'new', i => i.recent && i.date >= YEAR_AGO);
  add(top, 'top', () => true);
  const list = [...items.values()];
  const fresh = list.filter(i => i.new).length;
  const best = list.filter(i => i.top).length;
  if (fresh < 30 || best < 100) throw new Error(`${country}: suspiciously little data (${fresh} new, ${best} top)`);
  await writeFile(new URL(`${country}.json`, OUT), JSON.stringify({
    country, updated: NOW.toISOString(), items: list.map(({ recent: _, ...i }) => i),
  }));
  console.log(`${country}: ${fresh} new, ${best} top, ${list.length} titles`);
}

await mkdir(OUT, { recursive: true });
let failed = 0;
await Promise.all(COUNTRIES.map(async country => {
  // A failing country keeps its previous file.
  try { await build(country); } catch (err) { failed++; console.error(`${country} failed: ${err.message}`); }
}));
if (failed) process.exitCode = 1;
