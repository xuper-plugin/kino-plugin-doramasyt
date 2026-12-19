// @ts-check
// Kino plugin: DoramasYT -- Asian dramas in Spanish (Latino, Castilian or subtitled) from www.doramasyt.com.
// The catalog is the site's own (no TMDB): Home rows are its listings, search is its search, a show's episodes come from its
// caplist, and an episode's players are opened with the extractors in ./extractors (Mp4Upload, LuluVdo, MixDrop, StreamTape).
// Declared hosts: the site, those four players and the pages they redirect to. `streamHosts: "any"` is for the CDNs the files sit on.

import { SITE, GENRES, baseOf, watchUrl, langOf, parseCards, parseShow, parseFacts, parseLatestEpisodes, parseEpisodeNumbers, parsePlayers, parseIframe } from "./doramasyt.js";
import { makeReq, UA } from "./util/http.js";
import { makeStandardScreen } from "./std/index.js";
import { rankServers } from "./std/rank.js";
import { LOGO, LOGO_ASPECT } from "./logo.js";
import { resolveViaHelper, resolverInstalled } from "./resolve-door.js";
import { searchWithTerms } from "./util/terms.js";
import { addArt, showArt, cachedArt } from "./art.js";
import { homeWithin, within } from "./util/home.js";

// Kino waits for every request a call left running before it delivers the call's answer (quickjs-kt joins the pending async work), so a Home that
// gave up on a slow row at its own budget was still held until that row's request ended, or retried: measured on users' devices Home ran 21-34 s
// with rows logged as "skipped: its source did not answer in time", and Kino threw the whole answer away at 20 s. Asking Kino to drop what a call
// leaves running (the prelude reads this flag after every call; Kino 0.9.55 and later, an older one ignores it) lets the answer leave at the budget.
globalThis.__kinoDropPendingFetches = true;


const RESOLVE_MS = 40000;
const MAX_COPIES = 8;
const TRY_AT_ONCE = 3; // servers opened together (without the hidden browser) when a title is played
const MAX_CAPTURES = 1;

// A WebView capture costs up to 20 s whether or not it finds the video, so the budget is spent on the ATTEMPT, and a capture
// only starts if a whole page still fits before this resolve's deadline (Kino gives a browser plugin 75 s; a resolve that
// chained several failed captures ran past it and the person was left on an endless spinner).
const CAPTURE_PAGE_MS = 23000;
/** Spend one hidden-browser capture if the budget and the clock allow it; asked right before the capture starts. */
function takeCapture(budget) {
  if (!budget || budget.captures <= 0 || budget.deadline - Date.now() < CAPTURE_PAGE_MS) return false;
  budget.captures -= 1;
  return true;
}

const CACHE_MS = 10 * 60 * 1000;
const YEAR = new Date().getUTCFullYear(); // the "Estrenos" rows follow the current year on their own
const STATS_KEY = "srvStats"; // learned per-server success, so the ones that work for this device are tried first
const STATS_CAP = 24; // halve the counts past this, so a server that recovers climbs back

// ---- i18n ----

const STRINGS = {
  es: {
    onAir: "En emisión", dramas: "Doramas", movies: "Películas", news: "Novedades", genres: "Géneros", newEpisodes: "Capítulos nuevos", more: "Más doramas", moreMovies: "Más películas", episodeShort: "Cap.",
    estrenos: "Estrenos", liveAction: "Live Action", moviesNew: "Películas nuevas",
    heroText: "Doramas en español, con capítulos nuevos cada semana.", statusLine: "Carátulas guardadas: {n}", cacheCleared: "Caché vaciada.",
    lat: "Latino", esp: "Castellano", sub: "Subtitulado", episode: "Capítulo",
    unavailable: "El servicio no está disponible en este momento.",
    noEpisodes: "No se encontraron capítulos de este dorama.",
    noStreams: "Ningún servidor de este capítulo abrió. Prueba más tarde.",
    heroOnAir: "Doramas en emisión, con capítulos nuevos cada semana.",
    needResolver: "Para reproducir, abre DoramasYT Plus desde el menú e instala el motor de reproducción que te pedirá.",
  },
  en: {
    onAir: "On air", dramas: "Dramas", movies: "Movies", news: "What's new", genres: "Genres", newEpisodes: "New episodes", more: "More dramas", moreMovies: "More movies", episodeShort: "Ep.",
    estrenos: "New releases", liveAction: "Live Action", moviesNew: "New movies",
    heroText: "Dramas in Spanish, with new episodes every week.", statusLine: "Covers kept: {n}", cacheCleared: "Cache cleared.",
    lat: "Latino", esp: "Castilian", sub: "Subtitled", episode: "Episode",
    unavailable: "The service is not available right now.",
    noEpisodes: "No episodes found for this drama.",
    noStreams: "No server of this episode opened. Try again later.",
    heroOnAir: "Dramas on air, with new episodes every week.",
    needResolver: "To play, open DoramasYT Plus from the menu and install the playback engine it asks for.",
  },
};
const t = (key) => {
  const lang = String(kino.lang || "").toLowerCase().startsWith("es") ? "es" : "en";
  return STRINGS[lang][key] || STRINGS.es[key] || key;
};

// ---- helpers ----

const text = (r) => r.text();

async function getPage(url, headers) {
  const r = await kino.fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "es-MX,es;q=0.9", ...(headers || {}) }, timeoutMs: 15000 });
  if (!r.ok) throw kino.error("unavailable", `DoramasYT ${r.status} ${url}`, { userMessage: t("unavailable") });
  return text(r);
}

/** A listing or search answer kept in memory-friendly storage for a few minutes (small: a page of cards). */
async function cached(key, fn) {
  try {
    const raw = kino.storage.get("c:" + key);
    const e = raw ? JSON.parse(raw) : null;
    if (e && Date.now() - e.at < CACHE_MS) return e.v;
  } catch (_) { /* no cache */ }
  const v = await fn();
  if (Array.isArray(v) && !v.length) return v; // an empty answer may be a throttle or a hiccup: not kept
  try { kino.storage.set("c:" + key, JSON.stringify({ at: Date.now(), v }), { ttlMs: CACHE_MS }); } catch (_) { /* a full storage only costs a refetch */ }
  return v;
}

function toItem(card, kind, genreName) {
  const lang = langOf(card.title);
  const badge = lang === "lat" ? t("lat") : lang === "esp" ? t("esp") : t("sub");
  const item = {
    id: (kind === "movie" ? "m-" : "d-") + card.slug,
    ref: (kind === "movie" ? "m:" : "d:") + card.slug,
    title: card.title.replace(/\s+(latino|castellano)$/i, "").trim() || card.title,
    kind,
    badges: [badge],
    lang: lang === "lat" ? "es-419" : lang === "esp" ? "es-ES" : undefined,
  };
  if (card.poster) item.poster = card.poster;
  if (!item.lang) delete item.lang;
  if (genreName) item.genres = [genreName];
  return item;
}

const LISTINGS = {
  emision: { path: "/emision", titleKey: "onAir", kind: "series" },
  estrenos: { path: `/doramas?fecha=${YEAR}`, titleKey: "estrenos", kind: "series" },
  doramas: { path: "/doramas", titleKey: "dramas", kind: "series" },
  liveaction: { path: "/doramas?categoria=live-action", titleKey: "liveAction", kind: "series" },
  peliculas: { path: "/doramas?categoria=pelicula", titleKey: "movies", kind: "movie" },
  pelisnew: { path: `/doramas?categoria=pelicula&fecha=${YEAR}`, titleKey: "moviesNew", kind: "movie" },
};

/**
 * `{ path, titleKey, kind, start }` for a browse ref: "list:<name>" or "genre:<slug>", with ":p<n>" when it starts at page n (the
 * "Más películas" row is page 2, so its "Ver más" goes on from there); null for anything else.
 */
function listingOf(ref) {
  const m = /^(list|genre):([a-z0-9-]+)(?::p([1-9]\d{0,3}))?$/.exec(String(ref || ""));
  if (!m) return null;
  const start = m[3] ? Number(m[3]) : 1;
  if (m[1] === "list") return LISTINGS[m[2]] ? { ...LISTINGS[m[2]], name: m[2], start } : null;
  const g = GENRES.find((x) => x.slug === m[2]);
  return g ? { path: "/genero/" + g.slug, title: g.title, kind: "series", name: "genre-" + g.slug, start } : null;
}

/** What the person chose in Ajustes ▸ DoramasYT to show: everything, only what is dubbed (Latino, Castellano) or only what is subtitled. */
function audioChoice() {
  try { const v = kino.config.get("audio"); return v === "dub" || v === "sub" ? v : "all"; } catch (_) { return "all"; }
}
const byAudio = (cards) => {
  const a = audioChoice();
  if (a === "all") return cards;
  return cards.filter((c) => (langOf(c.title) !== "sub") === (a === "dub"));
};

async function listing(def, page) {
  const url = SITE + def.path + (page > 1 ? (def.path.includes("?") ? "&" : "?") + "page=" + page : "");
  return cached(`${def.name}:${page}`, async () => parseCards(await getPage(url)));
}

/** A Home or section row: the first page of a listing, art on its first cards, a "Ver más" ref. */
async function rowOf(id, def, ref) {
  const cards = byAudio(await listing(def, 1));
  const items = cards.slice(0, 20).map((c) => toItem(c, def.kind, def.title));
  return items.length ? { id, title: def.title || t(def.titleKey), items, ref, genre: def.kind === "movie" ? "peliculas" : "doramas" } : null;
}

/** The "Capítulos actualizados" cards of the home page, as shows with their newest episode; null when fewer than three shows (a bulk upload of one show is not news). */
async function newEpisodesRow() {
  const cards = await cached("latest", async () => parseLatestEpisodes(await getPage(SITE + "/")));
  const shown = byAudio(cards.map((c) => ({ ...c })));
  const items = shown.slice(0, 20).map((c) => { const it = toItem(c, "series"); it.badges = [`${t("episodeShort")} ${c.episode}`, ...(it.badges || [])]; return it; });
  return items.length >= 3 ? { id: "nuevos", title: t("newEpisodes"), items, genre: "doramas" } : null;
}

const safeRow = async (id, fn) => { try { return await fn(); } catch (e) { kino.log("row " + id + ": " + (e && e.message)); return null; } };
const listRow = (name) => safeRow(name, () => rowOf(name, listingOf("list:" + name), "list:" + name));
const genreRow = (g) => safeRow("genre-" + g.slug, () => rowOf("genre-" + g.slug, listingOf("genre:" + g.slug), "genre:" + g.slug));

/** TMDB art over the cards of the rows, spread so each row gets its first cards (see art.js). */
async function withArt(rows) {
  const order = [];
  for (let i = 0; i < 20; i++) for (const row of rows) if (row.items[i]) order.push(row.items[i]);
  await addArt(order);
  return rows;
}

// ---- exports ----

export async function home() {
  const started = Date.now();
  const rows = await homeWithin([
    () => safeRow("nuevos", newEpisodesRow),
    () => listRow("estrenos"),
    () => listRow("emision"),
    () => listRow("doramas"),
    () => listRow("peliculas"),
  ], { budgetMs: 8000 });
  // The cover art is a nicety that used to run after the rows with no limit of its own: it gets what is left of ~13 s and carries on into the cache.
  await within(Math.max(0, 13000 - (Date.now() - started)), withArt(rows));
  return rows;
}

export async function browse(ref, cursor) {
  const def = listingOf(ref);
  if (!def) return { items: [] };
  const page = cursor ? Math.max(1, parseInt(cursor, 10) || 1) : def.start;
  const cards = await listing(def, page);
  const items = byAudio(cards).map((c) => toItem(c, def.kind));
  await addArt(items);
  return { items, next: cards.length >= 24 ? String(page + 1) : undefined };
}

async function searchOne(arg) {
  const q = String(typeof arg === "string" ? arg : (arg && arg.q) || "").trim();
  if (q.length < 2) return [];
  const cards = await cached("s:" + q.toLowerCase(), async () => parseCards(await getPage(`${SITE}/buscar?q=${encodeURIComponent(q)}`)));
  return addArt(byAudio(cards).slice(0, 40).map((c) => toItem(c, "series")));
}

export const search = (arg) => searchWithTerms(arg, searchOne);

// ---- the plugin's own section, categories and details ----

const SECTION_TABS = () => [
  { id: "novedades", label: t("news") },
  { id: "doramas", label: t("dramas") },
  { id: "peliculas", label: t("movies") },
  { id: "generos", label: t("genres") },
];

/** The hero of a section: the first show that has TMDB art (background and synopsis), else the first show with the plain line. */
function heroOf(rows) {
  const first = rows.flatMap((r) => r.items)[0];
  if (!first) return undefined;
  const art = cachedArt(first.title) || {};
  const hero = { title: first.title, text: String(art.overview || t("heroText")).slice(0, 300) };
  if (art.backdrop) hero.image = art.backdrop;
  return hero;
}

export async function section({ tab } = {}) {
  const tabs = SECTION_TABS();
  const chosen = tabs.some((x) => x.id === tab) ? tab : "novedades";
  let rows = [];
  if (chosen === "novedades") {
    // The site's latest-episode block is often one show's bulk upload (newEpisodesRow needs >=3 distinct shows and comes
    // back null a lot); the listing rows keep Novedades full regardless. All rows load in parallel.
    rows = await Promise.all([safeRow("nuevos", newEpisodesRow), listRow("estrenos"), listRow("emision"), listRow("doramas"), listRow("peliculas")]);
  } else if (chosen === "doramas") {
    // The whole catalog, then by country (K/J/C/Thai) and Live Action.
    rows = await Promise.all([listRow("doramas"), ...GENRES.slice(0, 4).map(genreRow), listRow("liveaction")]);
  } else if (chosen === "peliculas") {
    const d = listingOf("list:peliculas");
    rows = await Promise.all([
      listRow("peliculas"), listRow("pelisnew"),
      safeRow("peliculas2", async () => { const items = byAudio(await listing(d, 2)).map((c) => toItem(c, "movie")); return items.length ? { id: "peliculas2", title: t("moreMovies"), items, ref: "list:peliculas:p2", genre: "peliculas" } : null; }),
    ]);
  } else {
    // By genre: the slugs after the four country ones (romance, comedia, drama, accion, misterio, fantasia, historico, escolar).
    rows = await Promise.all(GENRES.slice(4).map(genreRow));
  }
  rows = await withArt(rows.filter(Boolean));
  const answer = { tabs, tab: chosen, rows };
  const hero = heroOf(rows);
  if (hero) answer.hero = hero;
  return answer;
}

// ---- categories: a picture for every tile ----

/**
 * One picture per genre tile: a well-known title of it, as its TMDB backdrop at w780, each checked with a request (200, image/jpeg). Static on purpose: no extra request at runtime. Keys are the site's genre slugs; a genre not listed gets no art (Kino draws its plain tile).
 * Kino draws a tile's picture from `art` (any public https image).
 */
const TM = "https://image.tmdb.org/t/p/w780";
const TILE_ART = {
  "k-drama": TM + "/3yEHM2HT2vrUtO93YzTJNgEfiZG.jpg",
  "j-drama": TM + "/QZaPkNUvhdcKONuO2fXuqtcQRo.jpg",
  "c-drama": TM + "/ampkwvfwO7o5YMwYAVPKx1PLDaB.jpg",
  "thai-drama": TM + "/zcYqSMR4PcD4zFnVuXIGgt2Qi5.jpg",
  romance: TM + "/9XvDKzoFqDLepuC3K3FFXCuD8jc.jpg",
  comedia: TM + "/kKlzA0owtx63wxpiYxgzSXrx6yz.jpg",
  drama: TM + "/tmgtlnBnoFvk52xZBO7Z0pTmN9b.jpg",
  accion: TM + "/29jWaRhKtey1efp5G7Fu97NAmzz.jpg",
  misterio: TM + "/xuf7G4srLSFcC7Q8YbX7HHEmXG2.jpg",
  fantasia: TM + "/smSbK5cd8T9XHcxEUcems23BDEF.jpg",
  historico: TM + "/gQwa6X2nmTHkmDgAifU4wacNqp4.jpg",
  escolar: TM + "/nFrIKLtWiHiEApHEa1tvM2eDbbh.jpg",
};
const tileWithArt = (tile, art) => (art ? { ...tile, art } : tile);

export async function categories() {
  return GENRES.map((g) => tileWithArt({ id: "g-" + g.slug, title: g.title, ref: "genre:" + g.slug }, TILE_ART[g.slug]));
}

/** A movie's own page: its synopsis, genres, year and length from the site, the background and score from TMDB. */
export async function details(ref) {
  const m = /^[dm]:([a-z0-9-]+)$/i.exec(String(ref || ""));
  if (!m) return null;
  const html = await getPage(`${SITE}/dorama/${m[1]}`);
  const show = parseShow(html);
  const facts = parseFacts(html);
  const name = show.title.replace(/\s+(latino|castellano)$/i, "").trim() || show.title;
  const art = await showArt(name);
  const out = { overview: show.overview || art.overview, genres: show.genres.length ? show.genres : undefined, year: facts.year || art.year, runtimeMinutes: facts.minutes, rating: art.rating, backdrop: art.backdrop || show.backdrop, poster: art.poster || show.poster };
  for (const k of Object.keys(out)) if (out[k] === undefined || out[k] === "") delete out[k];
  return out;
}

// ---- Ajustes ▸ DoramasYT ----

export async function settingsStatus() {
  let n = 0;
  try { n = kino.storage.keys().filter((k) => k.startsWith("art2:")).length; } catch (_) { /* no storage */ }
  return { info: t("statusLine").replace("{n}", String(n)) };
}

export async function action(key) {
  if (key === "clearCache") {
    try { for (const k of kino.storage.keys()) if (k.startsWith("art2:") || k.startsWith("c:")) kino.storage.remove(k); } catch (_) { /* nothing to clear */ }
    return { message: t("cacheCleared") };
  }
  return { message: "" };
}

/** A show's episodes: the page, then the caplist POST with the page's own csrf token (and cookies). */
async function showEpisodes(slug) {
  const url = `${SITE}/dorama/${slug}`;
  const html = await getPage(url);
  const show = parseShow(html);
  if (!show.ajax) throw kino.error("not_found", "no caplist on " + url, { userMessage: t("noEpisodes") });
  const r = await kino.fetch(show.ajax, {
    method: "POST",
    headers: { "User-Agent": UA, "X-Requested-With": "XMLHttpRequest", Referer: url, Origin: SITE, Accept: "application/json, text/javascript, */*; q=0.01" },
    body: { form: { _token: show.token } },
    timeoutMs: 15000,
  });
  if (!r.ok) throw kino.error("unavailable", "caplist " + r.status, { userMessage: t("unavailable") });
  const numbers = parseEpisodeNumbers(await text(r));
  if (!numbers.length) throw kino.error("not_found", "no episodes for " + slug, { userMessage: t("noEpisodes") });
  return { show, numbers };
}

export async function episodes(ref) {
  const slug = /^[dm]:([a-z0-9-]+)$/i.exec(String(ref || ""))?.[1];
  if (!slug) throw kino.error("not_found", "unknown ref: " + ref);
  const { show, numbers } = await showEpisodes(slug);
  const name = show.title.replace(/\s+(latino|castellano)$/i, "").trim();
  const art = await showArt(name || show.title);
  const series = { title: name || undefined, poster: art.poster || show.poster, backdrop: art.backdrop || show.backdrop, overview: show.overview || art.overview || undefined, genres: show.genres.length ? show.genres : undefined, year: art.year, rating: art.rating };
  for (const k of Object.keys(series)) if (series[k] === undefined) delete series[k];
  return {
    series,
    episodes: numbers.map((n) => ({ season: 1, number: n, ref: `e:${slug}:${n}`, title: `${t("episode")} ${n}` })),
  };
}

// ---- resolve ----

/** The servers the shared kino-resolver can open, best first: the ones it resolves inline fast, then the gated ones
 *  (VOE/Filemoon/DoodStream) that it may hand to the WebView capture. `mega` has no resolver support and is left out. */
const SERVER_NAMES = { mp4upload: "Mp4Upload", voe: "VOE", streamtape: "StreamTape", mixdrop: "MixDrop", mxdrop: "MixDrop", filemoon: "Filemoon", doodstream: "DoodStream", dood: "DoodStream", lulu: "LuluVdo" };
const prettyName = (name) => { const k = Object.keys(SERVER_NAMES).find((x) => new RegExp(x, "i").test(name)); return k ? SERVER_NAMES[k] : name; };

// ---- learned server reliability (kept in storage, so it syncs across the person's devices) ----
function readStats() {
  try { const o = JSON.parse(kino.storage.get(STATS_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (_) { return {}; }
}
const statKey = (name) => String(prettyName(name) || name || "").toLowerCase();
/** Laplace-smoothed success rate of a server (unknown = 0.5), from the kept stats. */
function scoreOf(name, stats) { const s = stats[statKey(name)] || { ok: 0, fail: 0 }; return (s.ok + 1) / (s.ok + s.fail + 2); }
/** Record that a server opened (ok=true) or not; counts decay past STATS_CAP so a recovered server climbs back. Never throws. */
function noteServer(name, ok) {
  try {
    const stats = readStats();
    const k = statKey(name);
    const s = stats[k] || { ok: 0, fail: 0 };
    s[ok ? "ok" : "fail"] += 1;
    if (s.ok + s.fail > STATS_CAP) { s.ok = Math.round(s.ok / 2); s.fail = Math.round(s.fail / 2); }
    stats[k] = s;
    kino.storage.set(STATS_KEY, JSON.stringify(stats));
  } catch (_) { /* the stats are a nicety */ }
}

/** Every server the episode lists, in the STABLE order (the cp:<i> index points into this list): the hosts
 *  the resolver ranks best first, the rest after. The shared resolver covers far more hosts than it ranks, and a host it does not know
 *  inline is still handed to DoramasYT's WebView capture, so nothing the site offers is dropped up front. */
async function usable(players) {
  // kino-resolver's rank call orders the hosters (from its playback audit: Mixdrop/Streamtape/Dood ahead, Mp4upload's
  // 11 s start near the end); an older resolver leaves the site's own order.
  return (await rankServers(kino, players, (p) => p.name.toLowerCase().replace(/[^a-z0-9.]/g, ""))).slice(0, MAX_COPIES);
}

async function openPlayer(player, req, pageUrl, budget, capture = true) {
  const frame = await req(`${SITE}/reproductor?video=${encodeURIComponent(player.value)}`, { headers: { Referer: pageUrl } });
  if (!frame.ok) return null;
  const embed = parseIframe(await text(frame));
  if (!embed) return null;
  // Every hoster embed goes to the shared kino-resolver (door); a gated host (e.g. a future VOE) that comes back empty
  // is captured in DoramasYT's own hidden WebView while this resolve still has capture budget.
  const out = await resolveViaHelper(embed, kino, SITE + "/", capture ? () => takeCapture(budget) : false);
  return out;
}

function streamOf(out, lang, name) {
  return { url: out.url, mime: out.mime, headers: { "User-Agent": UA, ...(out.headers || {}) }, label: `${t(lang)} · ${prettyName(name)}`, ...(out.subtitles ? { subtitles: out.subtitles } : {}), ...(out.durationMs ? { durationMs: out.durationMs } : {}) };
}

/**
 * `ref` is an episode ("e:<slug>:<n>"), a movie ("m:<slug>", its one episode) or a lazy copy ("c:<slug>:<n>:<i>", the i-th usable
 * player of that episode), which is how the other servers reach the Server menu.
 */
export async function resolve(ref) {
  const m = /^(?:(e):([a-z0-9-]+):(\d+)|(m):([a-z0-9-]+)|(c):([a-z0-9-]+):(\d+):([0-9]))$/i.exec(String(ref || ""));
  if (!m) throw kino.error("not_found", "unknown ref: " + ref);
  if (!(await resolverInstalled(kino))) throw kino.error("unavailable", "resolver missing", { userMessage: t("needResolver") });
  const slug = m[2] || m[5] || m[7];
  const only = m[6] ? Number(m[9]) : null;
  const lang = langOf(slug);
  const req = makeReq(kino, { deadline: Date.now() + RESOLVE_MS });
  const budget = { captures: MAX_CAPTURES, deadline: Date.now() + RESOLVE_MS };

  // A movie is the site's episode 0 (a few are 1); an episode or a copy names its own number.
  // The caplist of a movie says 1 while its page is episodio-0, so a request for episode 1 may land on 0.
  const wantedN = Number(m[3] || m[8]);
  const tries = m[4] ? [0, 1] : wantedN === 1 ? [1, 0] : [wantedN];
  let number = tries[0], pageUrl = watchUrl(slug, number), html = null, lastError = null;
  for (const n of tries) {
    number = n; pageUrl = watchUrl(slug, n);
    try { html = await getPage(pageUrl, { Referer: `${SITE}/dorama/${slug}` }); break; } catch (e) { lastError = e; }
  }
  if (html == null) throw lastError;
  const players = await usable(parsePlayers(html));
  if (!players.length) throw kino.error("not_found", "no usable players on " + pageUrl, { userMessage: t("noStreams") });

  // Try order: for the automatic pick, the servers that have worked on this device first (learned score); the
  // alternatives menu and the cp:<i> indices stay in the stable list order, so a saved copy ref always names the
  // same server. An empty history leaves the static order untouched (the sort is stable).
  const stats = readStats();
  const order = only != null ? [only] : players.map((_, i) => i).sort((a, b) => scoreOf(players[b].name, stats) - scoreOf(players[a].name, stats));
  const failures = [];
  const deliver = (i, out) => {
    const stream = streamOf(out, lang, players[i].name);
    if (only == null) {
      const others = players.map((_, j) => j).filter((j) => j !== i);
      if (others.length) stream.alternatives = others.map((j) => ({ ref: `c:${slug}:${number}:${j}`, label: `${t(lang)} · ${prettyName(players[j].name)}` }));
      try { standard().notePlayed("d:" + slug); } catch (_) { /* never fails a play */ }
    }
    return stream;
  };
  // First the plain way, TRY_AT_ONCE servers together and no hidden browser: the best-placed one that opens plays. One
  // after another, three deleted files before a live one cost 7-11 s (measured 2026-11-24); together they cost the slowest.
  if (only == null) {
    for (let from = 0; from < order.length; from += TRY_AT_ONCE) {
      const batch = order.slice(from, from + TRY_AT_ONCE).filter((i) => players[i]);
      const got = await Promise.all(batch.map((i) => openPlayer(players[i], req, pageUrl, budget, false).catch(() => null)));
      batch.forEach((i, k) => noteServer(players[i].name, !!got[k]));
      const k = got.findIndex(Boolean);
      if (k >= 0) return deliver(batch[k], got[k]);
    }
  }
  // Nothing opened the plain way (or one server was asked for): one at a time, the hidden browser allowed.
  for (const i of order) {
    const player = players[i];
    if (!player) continue;
    try {
      const out = await openPlayer(player, req, pageUrl, budget);
      if (!out) { failures.push(`${player.name}: no stream`); if (only != null) noteServer(player.name, false); continue; }
      noteServer(player.name, true);
      return deliver(i, out);
    } catch (e) {
      failures.push(`${player.name}: ${(e && e.message) || e}`);
      if (only != null) noteServer(player.name, false);
    }
  }
  kino.log("resolve " + baseOf(slug) + " " + number + " failed: " + failures.join("; "));
  throw kino.error("not_found", "no player opened for " + pageUrl, { userMessage: t("noStreams") });
}

// ---- the screen: the standard xuper-plugin screen (src/std) ----

// DoramasYT delegates every hoster to kino-resolver (resolve() refuses with needResolver while it is missing), so the screen is the install gate until it is installed.
let std = null;
const standard = () => (std ??= makeStandardScreen({ pluginId: "doramasyt-plus", snapshot: "xuper-plugin/kino-plugin-doramasyt",
  kino, name: "DoramasYT Plus", logo: LOGO, logoAspect: LOGO_ASPECT, needsResolver: true, hasSettings: true,
  tabs: [
    { id: "novedades", label: "Novedades", labelEn: "What's new" },
    { id: "doramas", label: "Doramas", labelEn: "Dramas" },
    { id: "peliculas", label: "Películas", labelEn: "Movies" },
    { id: "generos", label: "Géneros", labelEn: "Genres" },
  ],
  loadTab: async (tabId) => ({ rows: (await section({ tab: tabId })).rows }),
}));

export async function screen(ctx) {
  await null;
  return standard().screen(ctx && typeof ctx === "object" ? ctx : {});
}

export async function screenEvent(ev) {
  await null;
  return standard().screenEvent(ev && typeof ev === "object" ? ev : {});
}

// std 1.7.0: the catalog door -- the author's other plugins (Da-Video) find titles here through Kino, and Kino opens and
// plays what they find in this plugin, with its own resolve.
import { catalogDoor, catalogEpisodesDoor } from "./std/catalog.js";
export const proto_catalog_search = catalogDoor(search);
export const proto_catalog_episodes = catalogEpisodesDoor(episodes);
