-- Schema for the company database. Works on any Postgres 14+ (local Postgres.app, Supabase, Neon).
-- Applied by `npm run db:import`, which is safe to run repeatedly.
-- Plain lat/lon columns keep it portable; PostGIS can be added later for vector tiles.

create extension if not exists pg_trgm; -- fast "contains" search on names

create table if not exists companies (
  cvr               text primary key,
  name              text not null,
  previous_name     text,
  status            text,
  legal_form        text not null,     -- app label, e.g. 'ApS', 'Enkeltmandsvirksomhed'
  legal_form_name   text,
  founded_on        date,
  industry_db25     text,               -- e.g. '56.11.10'
  industry_name     text,
  industry_group    text,               -- readable group, see shared/dk.ts
  industry_section  text,               -- hovedafdeling letter
  employees         int,                -- null = not reported
  employees_period  text,               -- month | quarter | year
  employees_as_of   text,               -- e.g. '2026-06'
  employee_history  jsonb not null default '[]',
  website           text,
  ad_protected      boolean not null default false,
  street            text,
  zip               text,
  city              text,
  municipality_code int,
  municipality      text,
  region            text,
  lat               double precision,
  lon               double precision,
  geo_quality       text,               -- 'address' (DAR) | 'postcode' | null
  -- Neutral prospect signals (see src/data/reference.ts). Scores are computed at query time.
  s_growth          boolean not null default false,
  s_size            boolean not null default false,
  s_age             boolean not null default false,
  s_newly           boolean not null default false,
  s_name            boolean not null default false,
  s_legal           boolean not null default false,
  s_locations       boolean not null default false,
  s_moved           boolean not null default false,
  s_noweb           boolean not null default false,
  s_b2c             boolean not null default false,
  cvr_updated_at    timestamptz,
  imported_at       timestamptz not null default now()
);
create index if not exists companies_latlon_idx on companies (lat, lon);
create index if not exists companies_db25_idx on companies (industry_db25);
create index if not exists companies_group_idx on companies (industry_group);
create index if not exists companies_founded_idx on companies (founded_on);
create index if not exists companies_zip_idx on companies (zip);
create index if not exists companies_name_trgm_idx on companies using gin (name gin_trgm_ops);
create index if not exists companies_city_trgm_idx on companies using gin (city gin_trgm_ops);
create index if not exists companies_industry_name_trgm_idx on companies using gin (industry_name gin_trgm_ops);

-- Pre-counted search facets (company types, branchekoder, cities, kommuner, industry groups)
-- so search suggestions don't aggregate the whole register on each keystroke.
-- Refreshed at the end of every `npm run db:import`.
create materialized view if not exists search_facets as
  select 'type' as kind, legal_form as value, max(legal_form_name) as label,
         null::text as muni, null::text as region, null::float8 as lat, null::float8 as lon, null::text as zips, count(*)::int as n
    from companies group by legal_form
  union all
  select 'code', industry_db25, max(industry_name), null, null, null, null, null, count(*)::int
    from companies where industry_db25 is not null group by industry_db25
  union all
  select 'city', city, city, max(municipality), max(region), avg(lat), avg(lon), string_agg(distinct zip, ' '), count(*)::int
    from companies where city is not null group by city
  union all
  select 'kommune', municipality, municipality, municipality, max(region), avg(lat), avg(lon), null, count(*)::int
    from companies where municipality is not null group by municipality
  union all
  select 'group', industry_group, industry_group, null, null, null, null, null, count(*)::int
    from companies where industry_group is not null group by industry_group
with no data;
create index if not exists search_facets_kind_idx on search_facets (kind);

-- Later: shortlist, saved searches and profiles move here from the browser's localStorage.
create table if not exists scoring_profiles (
  id      uuid primary key default gen_random_uuid(),
  name    text not null,
  weights jsonb not null
);

create table if not exists shortlist (
  cvr        text primary key,
  status     text not null default 'new' check (status in ('new', 'researching', 'contacted', 'client', 'not_relevant')),
  note       text not null default '',
  tags       text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists saved_searches (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  filter_json  jsonb not null,
  last_seen_at timestamptz
);
