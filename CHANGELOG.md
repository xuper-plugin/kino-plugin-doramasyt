# Changelog

## 0.8.7

- On the TV, the Telegram welcome sits in the middle of the screen and the floating Telegram button no longer shows

## 0.8.6

- Telegram link sheet text: «Vas a salir al grupo de Telegram oficial de Kino».

## 0.8.5

- Telegram link: Kino's «Abrir un enlace» sheet now says «Vas a salir al grupo de Kino en Telegram» (English: «You will go to the Kino group on Telegram»).

## 0.8.4

- Telegram switch kept 5 minutes instead of 15, so a change (like showing the welcome again) arrives within about 10 minutes.

## 0.8.3

- Telegram switch: waits up to 8 s for the switch file (mobile data) and, after a failed read, asks again a minute later instead of 15; meanwhile the last good copy is used.

## 0.8.2

- Telegram welcome: the button says "Continuar" (it goes on into the plugin) instead of "Cerrar"; the corner X stays.

## 0.8.1

- Telegram welcome: Close is now a full button as visible as Join, plus an X in the top right corner (joining is optional).

## 0.8.0

- New id `doramasyt-plus` and name "DoramasYT Plus": the id `doramasyt` belongs to another author's plugin in Kino's store, so the two collided (only one could be installed and the store listed only theirs).

## 0.7.0

- Telegram (std 1.12.0), behind the owner's remote switch: a welcome picture once per device (TV: QR; phone: tap or Join) and a Telegram floating button on the home

## 0.6.12

- Home rows open their full list with Ver más

## 0.6.11

- The catalog door also lists a series' episodes, for the author's other plugins (std 1.10.1)

## 0.6.10

- Categorías: every genre tile now shows a picture (a well-known show of the genre or country, static, no extra requests)

## 0.6.8

- Servers ordered by how well each hoster plays (kino-resolver's ranking) (std 1.9.2)

## 0.6.7

- A rich Home that opens at once: a ready slider (TMDB backdrops and synopses) and at least 4 rows, from a snapshot in this repository refreshed every 6 hours (the site only as a fallback) (std 1.8.1)

## 0.6.6

- Back arrow instead of the X: leaving goes back to where you came from (std 1.7.1)

## 0.6.5

- Catalog door: Da-Video finds titles here (std 1.7.0)

## 0.6.4

- Kino's own settings form shows again in Ajustes (settingsIn both); Retry keeps the queued work (std 1.6.2)

## 0.6.3

- Back closes the search box (the screen declares onBack while searching) instead of the whole screen (std 1.6.1)

## 0.6.2

- Back closes the search box instead of the screen; a tab Kino cut short offers Retry instead of skeletons; fewer TMDB lookups per tick (std 1.6.0)

## 0.6.1

- The standard screen catches up: a hero from TMDB backdrops when the site has none, TMDB lookups three at a time, one card shape per rail, a row's English title (std 1.5.1)

## 0.6.0

- The standard xuper-plugin screen (src/std 1.4.0): one bar with the logo and the name, Buscar (the words go to Kino's own search) and Ajustes (Kino's own form of the settings, and the donation); a hero of slides; cards and slides open Kino's own title page. The plugin's own search page is gone. apiVersion 30 (Kino 0.9.91).

## 0.2.4

- Home (and every call) leaves at its own budget: Kino waits for every request a call left running before it delivers the answer, so a Home that skipped a slow row was still held until that request ended or retried (measured on users' devices: Home ran 21-34 s with rows logged as skipped, and Kino threw the answer away at 20 s). The plugin now asks Kino to drop what a call leaves running (`globalThis.__kinoDropPendingFetches = true`, read by Kino 0.9.55 and later; an older Kino ignores it), with a test (`test/dropFetches.test.mjs`).

## 0.2.3

- Home answers inside Kino's 20 s. Measured on users' devices (TV boxes and sticks) Home ran 21-26 s and Kino threw the whole answer away: the rows were asked with `Promise.all`, so the slowest site (each request may wait 15 s) decided. Now the rows are asked together and the ones that answer inside 11 s are shown; slow ones go on filling the cache for the next opening, and the last Home that worked is kept (12 h) for when none answers in time (`src/util/home.js`, tests in `test/home.test.mjs`). The cover-art lookup that ran after the rows with no limit of its own now gets what is left of ~13 s and carries on into the cache.

## 0.2.2

- A search that finds nothing now tries the work's original title and the other titles Kino knows (`originalTitle`, `altTitles`) and the typed text cut at its first colon or dash, and an empty answer is no longer kept in the cache for ten minutes. (Found searching "Yosuga no Sora" in SoloLatino.)
  / Una búsqueda sin resultados ahora prueba el título original, los otros títulos que Kino conoce y el texto cortado en el primer dos puntos o guion; una respuesta vacía ya no se guarda diez minutos en la caché.

## 0.2.1

- Rows are tagged `doramas` (a full "Doramas" row in Kino's category Home) and genre rows carry their genre on every title; `telemetry` added.
  / Las filas llevan la categoría `doramas` y cada título de un género lleva su género; se agrega `telemetry`.

## 0.2.0

- Uses more of Kino's plugin API: a **section of its own** ("Doramas", with four tabs -- novedades, doramas, películas, géneros -- and a
  hero that borrows TMDB's background and synopsis), **categories** (the site's twelve genres, each a paged list), a **page of its
  own for a movie** (`details`: synopsis, genres, year, length, score and background), a **settings form** (show only dubbed or only
  subtitled titles, switch the TMDB covers off, clear the cache), a violet **theme**, the **download** capability, and a "Capítulos
  nuevos" row when at least three shows have a new episode. Needs Kino 0.9.55 (apiVersion 9).
  / Aprovecha más la API de Kino: sección propia con cuatro pestañas y héroe, categorías por género, ficha propia de las películas,
  ajustes (solo doblados o subtitulados, carátulas de TMDB, vaciar caché), tema violeta, descargas y fila de capítulos nuevos.

## 0.1.4

- Fix: the English title of a Korean drama no longer takes the cover of a remake that shares the name (TMDB names the original in Spanish); an Asian original near the top of the results wins over an exact name from another country.
  / Arreglo: el título en inglés de un dorama coreano ya no toma la carátula de un remake con el mismo nombre.

## 0.1.3

- Fix: two shows with one name (a Korean drama and its remake) no longer swap covers: the Korean, Japanese, Chinese or Thai original is preferred. Covers found by the earlier matching are looked up again.
  / Arreglo: dos series con el mismo nombre (un dorama coreano y su remake) ya no intercambian carátula; se prefiere el original asiático.

## 0.1.2

- The art lookup now says in the log what it did (how many titles, whether kino.tmdb exists, how many got a poster), to find out why a device shows no covers.
  / La búsqueda de carátulas deja en el registro lo que hizo.

## 0.1.1

- Fix: the covers show up. doramasyt.com keeps its images behind Cloudflare, which answers 403 to the HTTP client Kino loads images
  with, and a plugin cannot send headers with an image. The art now comes from TMDB, found by title (Kino brings its own key, no
  host to declare): a poster, year and rating on every card, and the poster and background on the show's page. Each answer is kept
  for 30 days; a call asks TMDB for at most 24 new titles, so the first Home has 8 covers a row and the next loads fill in the rest.
  / Arreglo: ahora salen las carátulas. El sitio bloquea las imágenes para el cliente de Kino; el arte sale de TMDB por título, con caché
  de 30 días y hasta 24 títulos nuevos por carga.

## 0.1.0

- First version: Home rows (en emisión, doramas, películas), search, episodes and playback from doramasyt.com, with the servers
  Mp4Upload, LuluVdo, StreamTape and MixDrop; the other servers of an episode are left out until they have an extractor.
  / Primera versión: filas de Inicio, búsqueda, capítulos y reproducción de doramasyt.com con Mp4Upload, LuluVdo, StreamTape y MixDrop.
