# Virksomhedslandskabet

A map of Danish companies that ranks them as prospects. You drag and zoom a map of Denmark, search by name,
CVR number, place, industry, branchekode (DB25) or company type, pick a scoring profile, and open a company
card with its score, signals, contacts and website/LinkedIn checks.

This is the first iteration (MVP). It shows **real CVR data** from a SQLite database, a local file or Turso (see "Pulling real CVR data"),
or built-in sample data with `VITE_DATA_SOURCE=sample`.

## Run it

Needs Node 20.19 or newer (`.nvmrc` says 24). The data scripts run on Node 20 too: the TypeScript
import step goes through `tsx`, which is installed with the project.

```bash
nvm use
npm install
npm run dev
```

Then open http://localhost:5173. `npm run build` makes a static site in `dist/`.

## What's in it

- **Map** (MapLibre GL, free CARTO vector base maps, light and dark). Companies are clustered when zoomed out,
  coloured by score, and the top 6 prospects plus the selected company get labelled, pulsing markers.
  Companies that moved recently get a dashed arc from their old address.
- **Unified search** with grouped suggestions: companies (name, former name, CVR), places (town, kommune,
  postnummer), industries, virksomhedsform, DB25 branchekoder (by code prefix like `43` or by title) and
  hovedafdelinger. Each pick becomes a removable filter chip.
- **More filters**: employee band, region, company age, online presence, and "hide advertising-protected"
  (on by default, CVR-loven § 19).
- **Scoring profiles**: four starter profiles from the plan (Branding, Website, Ads and marketing, Signage and
  print). "Edit weights" lets you change weights, rename, copy and delete profiles; the map re-ranks instantly.
- **Company card**: score and rank, employees with growth and a 5-year history, age, website, signal chips,
  contacts (with LinkedIn search links, nothing scraped), and website/LinkedIn checks. Links to CVR and the
  branchekode page.
- **Shortlist** with status (new, researching, contacted, client, not relevant) and a note.
- **New companies**: companies founded in the last 90 days.
- **Save search** and **Export CSV** of the current result.

Profiles, shortlist and saved searches are stored in the browser's localStorage for now.

## Code map

| Path | What |
| --- | --- |
| `src/data/types.ts` | Domain types (`Company`, `CompanyQuery`, `ScoringProfile`, ...) |
| `src/data/reference.ts` | Signals, starter profiles, legal forms, DB25 codes, places |
| `src/data/sample.ts` | Deterministic sample data generator |
| `src/data/provider.ts` | `CompanyProvider` interface, `SampleProvider`, scoring, `createProvider()` |
| `src/data/api.ts` | `ApiProvider`: the app's real-data source, calls `/api` |
| `src/composables/` | App state (profiles, shortlist, filters) and the query/result wiring |
| `src/components/` | Map, search, list panel, company card, profile editor, shortlist, new companies |
| `src/components/ui/` | shadcn-vue components |
| `db/schema.sql` | SQLite/Turso schema for the real data |
| `server/api.ts` | `/api` endpoints (query, company, suggest, recent) over SQLite/Turso |
| `netlify/functions/api.ts` | Runs `server/api.ts` on Netlify |
| `shared/dk.ts` | Kommune→region, legal forms, industry groups, hovedafdelinger |
| `scripts/` | CVR fetch/normalize, postcode geocoding, database import |

## Pulling real CVR data

Your CVR login goes in `.env`, which is gitignored. It is only read by the scripts below and never reaches the browser.

1. Open `.env` (already created from `.env.example`) and fill in `CVR_USER` and `CVR_PASSWORD`.
2. Check the login. This also saves one full record to `data/cvr/sample-record.json`:
   ```bash
   npm run cvr:check
   ```
3. Do a small test fetch, for example 500 companies in København (kommune 101):
   ```bash
   npm run cvr:fetch -- --kommune 101 --limit 500
   ```
   Leave out the options to copy the whole register. That takes a while and a few GB, and it can be
   restricted with repeated `--kommune` codes (751 Aarhus, 461 Odense, 851 Aalborg).
4. Turn the raw records into flat company rows with signals:
   ```bash
   npm run cvr:normalize
   ```
   This writes `data/cvr/companies.ndjson`, keeping only active companies (`--include-inactive` keeps them all).
   It also prints how many rows are missing a name, address, industry, founding date or employee count. After
   the first real run, high numbers there mean a CVR field name needs adjusting in `scripts/cvr/normalize.mjs`.

5. Give companies a map position. For now each one is placed near its postcode's centre (one cached
   OpenStreetMap lookup per postcode, about a second each):
   ```bash
   npm run geo:postcodes
   ```
6. Load them into the database (the local file `data/companies.db`, or Turso when `TURSO_DATABASE_URL` is set
   in `.env`). Takes about 2 minutes locally. Safe to re-run:
   ```bash
   npm run db:import
   ```
7. With `VITE_DATA_SOURCE=api` in `.env`, `npm run dev` now shows the real companies. The dev server serves
   `/api` from `server/api.ts`, the same code Netlify runs as a function in production.

`npm run data:refresh` runs steps 3–6 plus `map:export` in one go and stops at the first step that fails. Fetch options go
after `--` and are passed to the fetch step only, e.g. `npm run data:refresh -- --kommune 101`.

Only Danish addresses are kept. Companies registered in Greenland (39xx) or the Faroe Islands are skipped,
since the map and the postcode lookup cover Denmark only.

Everything under `data/` stays on your machine (gitignored). The CVR connection lives in one module,
`scripts/cvr/client.mjs`, so a move to Datafordeler only changes that file.

### Map data and database

The map ranks companies **in the browser**, from compact static files in `public/map/` (about 20 MB
compressed for all of Denmark, served from Netlify's CDN and cached by the browser). `npm run map:export`
writes them from `data/cvr/companies.ndjson`; commit `public/map/` after a refresh so Netlify serves the
new data. See `shared/mapdata.ts` for the format.
- A zoomed-in view loads the tiles it covers (each at most 12,000 companies), so its list and count are exact.
- A wide view (more than ~300,000 companies) uses an overview: the 200 biggest companies of each signal
  combination in each region. The count then shows as e.g. "6.960+".
- Filters that need every company (text, branchekode, place, size, age, region, website) load all tiles once.

Company details, search suggestions and "New companies" come from the database through `/api`: Turso
(hosted SQLite) in production, the local file `data/companies.db` in development. Those are lookups of a
few rows, which Turso handles quickly. (Ranking the map in Turso was too slow: it reads scattered rows at
a few milliseconds each, and a country view touches tens of thousands.)

To load the database: put `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in `.env` (leave them empty for the
local file) and run `npm run db:import`. It only writes companies that are new or whose data changed, so an
interrupted import can be started again (`-- --full` rewrites everything). A full first load writes about
3 million rows, a third of Turso's free 10 million a month. The import also writes `server/summary.json`,
a copy of the small summary tables the API falls back to if they couldn't be written; commit it too.

`API_DEBUG=1 npm run dev` logs how the (no longer used by the app) `/api/query` endpoint walks score levels.

### Known gaps

- **Map positions are approximate** (postcode centre plus a small offset). Exact positions need DAR address
  points from Datafordeler, which needs a Datafordeler user and API key.
- **No people or LinkedIn data** for real companies yet; the Contacts tab is empty for them.
- **Moved-address arcs** aren't drawn for real data (the old address has no coordinates).
- The list and map show the top 2,000 companies in the visible map area for the chosen profile.
- Company search in the search box matches the start of words in names (via the database); the "Search all
  fields" filter matches anywhere in the name, town or CVR number (in the browser).

## Deploy

`netlify.toml` is ready (build `npm run build`, publish `dist`, Node 24, SPA redirect) and `/api` runs as a
Netlify Function. Environment variables on Netlify:

| Variable | Value |
| --- | --- |
| `VITE_DATA_SOURCE` | `api` for real data. Leave it out to run on the built-in sample companies. |
| `TURSO_DATABASE_URL` | `libsql://<database>-<org>.turso.io` |
| `TURSO_AUTH_TOKEN` | A database token from the Turso dashboard. |

`VITE_DATA_SOURCE` is read at build time, so redeploy after changing it.

## Notes

- All sample names, CVR numbers, people and LinkedIn numbers are made up.
- Base map: © OpenStreetMap contributors © CARTO.
