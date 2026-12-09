# Virksomhedslandskabet

A map of Danish companies that ranks them as prospects. You drag and zoom a map of Denmark, search by name,
CVR number, place, industry, branchekode (DB25) or company type, pick a scoring profile, and open a company
card with its score, signals, contacts and website/LinkedIn checks.

This is the first iteration (MVP). It shows **real CVR data** from a local Postgres database (see "Pulling real CVR data"),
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
| `db/schema.sql` | Postgres schema for the real data |
| `server/api.ts` | `/api` endpoints (query, company, suggest, recent) over Postgres |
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
6. Load them into the database (`DATABASE_URL` in `.env`, local Postgres.app by default). Safe to re-run:
   ```bash
   npm run db:import
   ```
7. With `VITE_DATA_SOURCE=api` in `.env`, `npm run dev` now shows the real companies. The dev server serves
   `/api` from `server/api.ts`, the same code Netlify runs as a function in production.

`npm run data:refresh` runs steps 3–6 in one go and stops at the first step that fails. Fetch options go
after `--` and are passed to the fetch step only, e.g. `npm run data:refresh -- --kommune 101`.

Only Danish addresses are kept. Companies registered in Greenland (39xx) or the Faroe Islands are skipped,
since the map and the postcode lookup cover Denmark only.

Everything under `data/` stays on your machine (gitignored). The CVR connection lives in one module,
`scripts/cvr/client.mjs`, so a move to Datafordeler only changes that file.

### Local database

The app uses the Postgres server from Postgres.app with a database called `virksomhedslandskab`. If it
isn't running after a restart, open Postgres.app and press Start, or run:
```bash
/Applications/Postgres.app/Contents/Versions/18/bin/pg_ctl -D "$HOME/Library/Application Support/Postgres/var-18" start
```
The schema is in `db/schema.sql`; `db:import` applies it and refreshes the pre-counted search facets
(`search_facets`) that the search box uses.

### Known gaps

- **Map positions are approximate** (postcode centre plus a small offset). Exact positions need DAR address
  points from Datafordeler, which needs a Datafordeler user and API key.
- **No people or LinkedIn data** for real companies yet; the Contacts tab is empty for them.
- **Moved-address arcs** aren't drawn for real data (the old address has no coordinates).
- The list and map show the top 2,000 companies in the visible map area for the chosen profile.

## Deploy

`netlify.toml` is ready (build `npm run build`, publish `dist`, SPA redirect) and `/api` runs as a Netlify
Function. A deployed site needs a hosted Postgres (e.g. Supabase or Neon) with `DATABASE_URL` set in Netlify.
Nothing has been deployed.

## Notes

- All sample names, CVR numbers, people and LinkedIn numbers are made up.
- Base map: © OpenStreetMap contributors © CARTO.
