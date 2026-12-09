# Virksomhedslandskabet

A map of Danish companies that ranks them as prospects. You drag and zoom a map of Denmark, search by name,
CVR number, place, industry, branchekode (DB25) or company type, pick a scoring profile, and open a company
card with its score, signals, contacts and website/LinkedIn checks.

This is the first iteration (MVP). It runs on **built-in sample data** (422 made-up companies) behind a data
layer that can be swapped for real CVR data later.

## Run it

Needs Node 22 or newer (`.nvmrc` says 24).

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
| `src/composables/` | App state (profiles, shortlist, filters) and the query/result wiring |
| `src/components/` | Map, search, list panel, company card, profile editor, shortlist, new companies |
| `src/components/ui/` | shadcn-vue components |
| `supabase/schema.sql` | Draft Postgres/PostGIS schema for the real data |

## Swapping in real CVR data

The UI only talks to `CompanyProvider` (`query`, `getCompany`, `suggest`, `recent`). To go live:

1. Confirm CVR system-to-system access (see the plan's curl check) and load CVR + DAR into Supabase with a
   nightly job, using `supabase/schema.sql` as the starting point.
2. Add a `SupabaseProvider` in `src/data/` that calls a `search_companies` RPC (filters + weights in, scored
   rows out) and maps rows to `Company`.
3. Return it from `createProvider()` when `VITE_DATA_SOURCE=supabase` (see `.env.example`).
4. Move profiles and shortlist from localStorage to the `scoring_profiles` and `shortlist` tables.

## Deploy

`netlify.toml` is ready (build `npm run build`, publish `dist`, SPA redirect). Nothing has been deployed.

## Notes

- All sample names, CVR numbers, people and LinkedIn numbers are made up.
- Base map: © OpenStreetMap contributors © CARTO.
