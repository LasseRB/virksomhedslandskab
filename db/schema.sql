-- Schema for the company database: SQLite / libSQL (Turso in production, a local file in development).
-- Applied by `npm run db:import`, which is safe to run repeatedly.
--
-- Turso's free plan counts rows read, so the layout is built to read few rows per request:
--  * `sig` packs the ten prospect signals into one integer (bits in shared/dk.ts). A company's score
--    depends only on `sig` (plus the liked-industry fit), so the API fetches the best score levels
--    first through the (sig, cell) index and stops once it has enough companies.
--  * `cell` is a ~11 × 12 km grid square, so a map view only touches the squares it covers.
--  * `name_words` gives indexed word-prefix search on names instead of scanning the table.
--  * `search_facets`, `sig_list` and `cell_list` are small pre-counted tables rebuilt at the end of each import.

create table if not exists companies (
  cvr               text primary key,
  name              text not null,
  previous_name     text,
  status            text,
  legal_form        text not null,      -- app label, e.g. 'ApS', 'Enkeltmandsvirksomhed'
  legal_form_name   text,
  founded_on        text,               -- 'YYYY-MM-DD'
  industry_db25     text,               -- e.g. '56.11.10'
  industry_name     text,
  industry_group    text,               -- readable group, see shared/dk.ts
  industry_section  text,               -- hovedafdeling letter
  employees         integer,            -- null = not reported
  employees_period  text,               -- month | quarter | year
  employees_as_of   text,               -- e.g. '2026-06'
  employee_history  text not null default '[]',  -- JSON
  website           text,
  ad_protected      integer not null default 0,
  street            text,
  zip               text,
  city              text,
  municipality_code integer,
  municipality      text,
  region            text,
  lat               real,
  lon               real,
  cell              integer,            -- grid square, see cellOf() in shared/dk.ts
  geo_quality       text,               -- 'address' (DAR) | 'postcode' | null
  sig               integer not null default 0,  -- signal bits, see SIGNAL_BITS in shared/dk.ts
  cvr_updated_at    text,
  imported_at       text not null default (datetime('now'))
);
create index if not exists companies_sig_cell_idx on companies (sig, cell);
create index if not exists companies_db25_idx on companies (industry_db25);
create index if not exists companies_group_idx on companies (industry_group);
create index if not exists companies_form_idx on companies (legal_form);
create index if not exists companies_founded_idx on companies (founded_on);
create index if not exists companies_emp_idx on companies (employees);
create index if not exists companies_zip_idx on companies (zip);
create index if not exists companies_city_idx on companies (city);
create index if not exists companies_muni_idx on companies (municipality);

-- Lower-cased words of each company name, for "starts with" search on any word.
create table if not exists name_words (
  word text not null,
  cvr  text not null,
  primary key (word, cvr)
) without rowid;

-- Pre-counted search facets: company types, branchekoder, sections, cities, kommuner, industry groups.
create table if not exists search_facets (
  kind   text not null,   -- type | code | section | city | kommune | group | band (employees) | age
  value  text not null,
  label  text,
  key    text not null,   -- lower-cased label, for matching
  digits text,            -- branchekode without dots
  muni   text,
  region text,
  lat    real,
  lon    real,
  zips   text,            -- ' 8000 8200' (leading spaces, for prefix matching)
  n      integer not null
);

-- Distinct signal combinations and how many companies have each.
create table if not exists sig_list (
  sig integer primary key,
  n   integer not null
);

-- Companies per grid square, to estimate how many are in a map view.
create table if not exists cell_list (
  cell integer primary key,
  n    integer not null
);

-- Later: shortlist, saved searches and profiles move here from the browser's localStorage.
create table if not exists scoring_profiles (
  id      text primary key,
  name    text not null,
  weights text not null           -- JSON
);

create table if not exists shortlist (
  cvr        text primary key,
  status     text not null default 'new' check (status in ('new', 'researching', 'contacted', 'client', 'not_relevant')),
  note       text not null default '',
  tags       text not null default '[]',   -- JSON
  updated_at text not null default (datetime('now'))
);

create table if not exists saved_searches (
  id           text primary key,
  name         text not null,
  filter_json  text not null,
  last_seen_at text
);
