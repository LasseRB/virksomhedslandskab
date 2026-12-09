-- Draft schema for the real data source (Supabase Postgres + PostGIS), from the project plan.
-- Not applied anywhere yet. The app's `Company` type (src/data/types.ts) maps onto these columns.

create extension if not exists postgis;

create table companies (
  cvr             text primary key,
  name            text not null,
  status          text not null,               -- e.g. 'NORMAL', 'OPHØRT'
  legal_form      text not null,               -- e.g. 'ApS'
  founded_on      date,
  industry_db25   text,                        -- e.g. '56.11.10'
  industry_group  text,                        -- readable group, from `industries`
  employees_band  text,
  employees_count int,
  website         text,
  ad_protected    boolean not null default false,  -- reklamebeskyttelse
  street          text,
  zip             text,
  city            text,
  municipality_code int,
  geom            geography(point, 4326),
  geo_quality     text check (geo_quality in ('exact', 'rough')),
  updated_at      timestamptz not null default now()
);
create index companies_geom_idx on companies using gist (geom);
create index companies_industry_idx on companies (industry_db25);

create table company_history (
  cvr        text references companies (cvr) on delete cascade,
  kind       text not null check (kind in ('name', 'employees', 'legal_form', 'address')),
  value      text,
  valid_from date,
  valid_to   date
);
create index company_history_cvr_idx on company_history (cvr, kind);

create table production_units (
  pnr     text primary key,
  cvr     text references companies (cvr) on delete cascade,
  address text,
  started_on date,
  geom    geography(point, 4326)
);

-- DAR address points used for offline geocoding.
create table addresses (
  id                uuid primary key,
  municipality_code int,
  road_code         int,
  house_no          text,
  postcode          text,
  street_name       text,
  geom              geography(point, 4326)
);
create index addresses_match_idx on addresses (municipality_code, road_code, house_no);

create table industries (
  code  text primary key,   -- DB25
  name  text not null,
  "group" text,
  liked boolean not null default false
);

-- Neutral signals, recomputed nightly. Scores are computed at query time from profile weights.
create table company_signals (
  cvr       text primary key references companies (cvr) on delete cascade,
  growth    boolean not null default false,
  size      boolean not null default false,
  age       boolean not null default false,
  newly     boolean not null default false,
  name      boolean not null default false,
  legal     boolean not null default false,
  locations boolean not null default false,
  moved     boolean not null default false,
  noweb     boolean not null default false,
  b2c       boolean not null default false,
  fit       boolean not null default false
);

create table scoring_profiles (
  id      uuid primary key default gen_random_uuid(),
  name    text not null,
  weights jsonb not null    -- { "growth": 25, "size": 20, ... }
);

create table shortlist (
  cvr        text primary key references companies (cvr),
  status     text not null default 'new' check (status in ('new', 'researching', 'contacted', 'client', 'not_relevant')),
  note       text not null default '',
  tags       text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table saved_searches (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  filter_json  jsonb not null,
  last_seen_at timestamptz
);

-- Sketch of the RPC the Supabase provider would call:
--   search_companies(filters jsonb, weights jsonb, bbox geometry, max_rows int)
--   returns table (cvr text, score int, ...)
-- It filters companies + company_signals, computes
--   round(100 * sum(weight where signal) / sum(weight)) as score,
-- excludes ad_protected when asked, and orders by score desc.
