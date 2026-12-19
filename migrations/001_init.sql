-- The one source of truth. Everything lives in the schema "mama". Runs on Postgres 16+ (Neon) and PGlite.
create schema if not exists mama;
set search_path = mama, pg_catalog;

create table settings (
  id int primary key default 1 check (id = 1),
  stop_all boolean not null default false,          -- the global kill switch
  live_allowed boolean not null default false,      -- while false nothing is ever really posted
  updated_at timestamptz not null default now()
);
insert into settings default values;

create table babies (
  slug text primary key check (slug ~ '^[a-z][a-z0-9_]{1,29}$'),
  name text not null,
  status text not null default 'setting_up' check (status in ('setting_up','dry_run','live')),
  paused boolean not null default false,            -- this baby's own kill switch
  pause_reason text,
  taste_ok boolean not null default false,          -- the owner watched the first videos and said yes
  made_for_kids boolean,                            -- null = not decided. A baby can't go live without it
  config jsonb not null,                            -- the whole form (checked by src/registry.mjs)
  slots_now jsonb,                                  -- posting times after Mama learned from real numbers (null = the form's)
  created_at timestamptz not null default now(),
  check (status <> 'live' or (made_for_kids is not null and taste_ok))
);

-- One account belongs to one baby, for ever. The token is encrypted and tied to exactly this row.
create table accounts (
  baby text not null references babies(slug),
  platform text not null check (platform in ('youtube','tiktok','instagram','facebook','x')),
  external_id text not null,
  token_enc text,
  token_expires_at timestamptz,
  status text not null default 'connected' check (status in ('connected','off','broken')),
  primary key (baby, platform),
  unique (platform, external_id)
);

create table videos (
  id bigint generated always as identity primary key,
  code text not null unique,                        -- one video, one owner, so two babies can never hold it
  baby text not null references babies(slug),
  kind text not null default 'short' check (kind in ('short','long')),
  title text not null,
  script text not null default '',
  topic text not null default 'other',
  quality real not null default 0,
  seconds real not null default 0,
  asset text,                                       -- where the finished file is in the working bank
  bytes bigint,
  sha256 text,
  prints jsonb not null default '{}',               -- {text:[...], frames:[...]}
  meta jsonb not null default '{}',                 -- descriptions, captions, tags per platform
  parts bigint[] not null default '{}',             -- for a long video: the shorts inside it
  status text not null default 'raw' check (status in ('raw','ready','blocked','retired')),
  blocked_why text,
  made_at timestamptz not null default now(),
  unique (id, baby)
);
create index on videos (baby, status, kind);

create table posts (
  id bigint generated always as identity primary key,
  baby text not null,
  video bigint not null,
  platform text not null,
  due_at timestamptz not null,
  status text not null default 'planned' check (status in ('planned','approved','claimed','posted','dry','failed','unsure','cancelled')),
  tries int not null default 0,
  claimed_at timestamptz,
  done_at timestamptz,
  remote_id text,
  error text,
  payload jsonb,
  foreign key (video, baby) references videos(id, baby)   -- a baby can only post its own videos
);
-- A video goes to a platform once, whichever baby asks.
create unique index posts_once on posts (platform, video) where status <> 'cancelled';
create index on posts (status, due_at);
create index on posts (baby, due_at);

create table runs (
  id bigint generated always as identity primary key,
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  work jsonb,
  reason text
);
create index on runs (job, started_at desc);

create table used (day date not null, what text not null, who text not null default '', amount numeric not null default 0, primary key (day, what, who));

create table numbers (
  day date not null, baby text not null references babies(slug), platform text not null, video bigint references videos(id),
  views bigint not null default 0, watch_seconds bigint not null default 0, likes bigint not null default 0, shares bigint not null default 0, comments bigint not null default 0,
  primary key (day, platform, video)
);
create index on numbers (baby, day);
create table followers (day date not null, baby text not null references babies(slug), platform text not null, total bigint not null, primary key (day, baby, platform));

create table comments (
  id bigint generated always as identity primary key,
  baby text not null references babies(slug), platform text not null, remote_id text not null, body text not null, sort text not null,
  plan text not null check (plan in ('reply','hide','wait','ignore')), reply text, status text not null default 'open' check (status in ('open','done','dry')),
  at timestamptz not null default now(), unique (platform, remote_id)
);

create table stories (
  id bigint generated always as identity primary key,
  baby text not null references babies(slug), origin text not null check (origin in ('inbox','baby')), title text not null, body text not null,
  status text not null default 'new' check (status in ('new','accepted','blocked','made')), why text, inbox_key text unique, at timestamptz not null default now()
);

create table weeks (
  monday date primary key,
  status text not null default 'asked' check (status in ('asked','approved','fix','auto')),
  note text, samples jsonb not null default '[]', asked_at timestamptz not null default now(), answered_at timestamptz
);

create table alerts (
  id bigint generated always as identity primary key,
  level text not null check (level in ('info','warning','critical')), baby text references babies(slug), kind text not null, message text not null,
  at timestamptz not null default now(), closed_at timestamptz, pushed_at timestamptz
);
create unique index alerts_open_once on alerts (kind, coalesce(baby, '')) where closed_at is null;

-- Ideas from the numbers. Mama may write them down, only the owner can accept them (no self changing rules).
create table ideas (id bigint generated always as identity primary key, baby text references babies(slug), idea text not null, evidence jsonb not null, status text not null default 'asked' check (status in ('asked','accepted','declined')), at timestamptz not null default now());

create table reports (day date not null, baby text not null default '', body jsonb not null, primary key (day, baby));

-- ---------------------------------------------------------------- the app's only doors
create or replace function page() returns jsonb language sql stable security definer set search_path = mama, pg_catalog as $$
  select jsonb_build_object(
    'stopped', (select stop_all from settings), 'live', (select live_allowed from settings),
    'beat', (select max(finished_at) from runs where job = 'mama' and ok),
    'clock', (select max(finished_at) from runs where job = 'clock' and ok),
    'gpuUsed', (select coalesce(sum(amount), 0) from used where what = 'gpu_hours' and day >= date_trunc('week', now())::date),
    'babies', (select coalesce(jsonb_agg(jsonb_build_object(
        'slug', b.slug, 'name', b.name, 'status', b.status, 'paused', b.paused, 'why', b.pause_reason, 'lang', b.config->>'language', 'niche', b.config->>'niche',
        'ready', (select count(*) from videos v where v.baby = b.slug and v.kind = 'short' and v.status = 'ready' and not exists (select 1 from posts p where p.video = v.id and p.status in ('posted','dry','claimed','unsure'))),
        'perDay', coalesce((b.config->'targets'->>'shortsPerDay')::int, 0),
        'today', (select count(distinct p.video) from posts p where p.baby = b.slug and p.status in ('posted','dry') and (p.due_at at time zone (b.config->>'timezone'))::date = (now() at time zone (b.config->>'timezone'))::date),
        'planned', (select count(distinct p.video) from posts p where p.baby = b.slug and p.status <> 'cancelled' and (p.due_at at time zone (b.config->>'timezone'))::date = (now() at time zone (b.config->>'timezone'))::date),
        'waiting', (select count(*) from comments c where c.baby = b.slug and c.plan = 'wait' and c.status = 'open')
      ) order by b.created_at, b.slug), '[]') from babies b),
    'week', (select to_jsonb(w) from weeks w order by monday desc limit 1),
    'ideas', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'baby', i.baby, 'idea', i.idea) order by i.id desc), '[]') from ideas i where i.status = 'asked'),
    'alerts', (select coalesce(jsonb_agg(x), '[]') from (select id, level, baby, kind, message, at from alerts where closed_at is null order by at desc limit 30) x))
$$;

create or replace function page_baby(who text) returns jsonb language sql stable security definer set search_path = mama, pg_catalog as $$
  select jsonb_build_object('slug', b.slug, 'name', b.name, 'status', b.status, 'paused', b.paused, 'why', b.pause_reason, 'angle', b.config->>'angle', 'timezone', b.config->>'timezone',
    'kids', b.made_for_kids, 'connected', (select coalesce(jsonb_agg(a.platform), '[]') from accounts a where a.baby = b.slug and a.status = 'connected'),
    'next', (select coalesce(jsonb_agg(x), '[]') from (select min(p.due_at) as at, v.title, v.kind, jsonb_agg(p.platform order by p.due_at) as platforms from posts p join videos v on v.id = p.video where p.baby = b.slug and p.status in ('planned','approved') and p.due_at > now() group by p.video, v.title, v.kind order by 1 limit 12) x),
    'recent', (select coalesce(jsonb_agg(x), '[]') from (select max(p.done_at) as at, v.title, bool_or(p.status = 'dry') as dry, jsonb_agg(p.platform order by p.due_at) as platforms from posts p join videos v on v.id = p.video where p.baby = b.slug and p.status in ('posted','dry') group by p.video, v.title order by 1 desc limit 8) x),
    'numbers', (select coalesce(jsonb_agg(x), '[]') from (select platform, sum(views) as views, sum(likes) as likes, sum(shares) as shares, sum(watch_seconds) as watch from numbers where baby = b.slug and day > current_date - 28 group by platform order by 2 desc) x),
    'top', (select to_jsonb(x) from (select v.title, sum(n.views) as views from numbers n join videos v on v.id = n.video where n.baby = b.slug group by v.id, v.title order by 2 desc limit 1) x),
    'comments', (select coalesce(jsonb_agg(x), '[]') from (select id, platform, body, sort, at from comments where baby = b.slug and plan = 'wait' and status = 'open' order by at desc limit 20) x))
  from babies b where b.slug = who
$$;

-- The file behind a Sunday sample, and only those: the page can't ask for any other video.
create or replace function page_sample(which text) returns text language sql stable security definer set search_path = mama, pg_catalog as $$
  select v.asset from videos v where v.code = which and exists (select 1 from weeks w, jsonb_array_elements(w.samples) s where s->>'code' = which and w.monday > current_date - 14)
$$;

create or replace function page_pause(who text, want boolean) returns text language plpgsql security definer set search_path = mama, pg_catalog as $$
begin
  if who = 'all' then update settings set stop_all = want, updated_at = now(); return 'ok'; end if;
  update babies set paused = want, pause_reason = case when want then 'You paused it' end where slug = who;
  return case when found then 'ok' else 'not_found' end;
end $$;

create or replace function page_sunday(day date, answer text, words text) returns text language plpgsql security definer set search_path = mama, pg_catalog as $$
declare babies_shown text[];
begin
  if answer not in ('approved','fix') then return 'bad'; end if;
  select array(select distinct s->>'baby' from weeks w, jsonb_array_elements(w.samples) s where w.monday = day) into babies_shown;
  update weeks set status = answer, note = nullif(left(words, 500), ''), answered_at = now() where monday = day and status in ('asked','fix','auto');
  if not found then return 'not_found'; end if;
  if answer = 'approved' then
    update babies set taste_ok = true where slug = any(babies_shown);
    update posts set status = 'approved' where status = 'planned' and due_at >= day and due_at < day + 8 and baby = any(babies_shown);
  else
    update posts set status = 'planned' where status = 'approved' and due_at >= day and due_at < day + 8;
  end if;
  return 'ok';
end $$;

create or replace function page_alert_seen(which bigint) returns text language plpgsql security definer set search_path = mama, pg_catalog as $$
begin update alerts set closed_at = now() where id = which and closed_at is null; return case when found then 'ok' else 'not_found' end; end $$;

-- For the app's hourly push: how many new alerts, marked in the same step so nobody is pinged twice.
-- It also watches the watchdog: if the clock itself went quiet for two hours, that becomes an alert too.
create or replace function page_push_due() returns int language plpgsql security definer set search_path = mama, pg_catalog as $$
declare last timestamptz; n int;
begin
  select max(finished_at) into last from runs where job = 'clock';
  if last < now() - interval '2 hours' and not (select stop_all from settings) then
    insert into alerts (level, kind, message) values ('critical', 'clock_silent', 'The clock stopped waking up. Nothing is posted and nobody watches Mama.') on conflict do nothing;
  elsif last >= now() - interval '2 hours' then
    update alerts set closed_at = now() where kind = 'clock_silent' and closed_at is null;
  end if;
  with x as (update alerts set pushed_at = now() where closed_at is null and pushed_at is null and (level <> 'info' or kind = 'sunday') returning 1) select count(*)::int into n from x;
  return n;
end $$;

-- ---------------------------------------------------------------- least access
revoke all on schema mama from public;
revoke all on all functions in schema mama from public;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'mama_engine') then create role mama_engine nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'mama_clock') then create role mama_clock nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'arya_page') then create role arya_page nologin; end if;
end $$;
grant usage on schema mama to mama_engine, mama_clock, arya_page;
alter role mama_engine set search_path = mama, pg_catalog;
alter role mama_clock set search_path = mama, pg_catalog;
alter role arya_page set search_path = mama, pg_catalog;
-- Mama reads everything, but can't flip live_allowed, taste_ok, made_for_kids or a baby's config: those are the owner's.
grant select on all tables in schema mama to mama_engine;
revoke select (token_enc) on accounts from mama_engine;
revoke select on accounts from mama_engine;
grant select (baby, platform, external_id, token_expires_at, status) on accounts to mama_engine;
grant insert, update on videos, posts, runs, used, numbers, followers, comments, stories, weeks, alerts, reports to mama_engine;
grant insert on ideas to mama_engine;
grant update (paused, pause_reason, slots_now) on babies to mama_engine;
-- The clock only posts: no stories, no settings, no style guides beyond what it reads.
grant select on settings, babies, videos, posts, runs, used, accounts to mama_clock;
grant update (status, tries, claimed_at, done_at, due_at, remote_id, error, payload) on posts to mama_clock;
grant insert, update on runs, used, alerts to mama_clock;
grant select on alerts to mama_clock;
grant update (paused, pause_reason) on babies to mama_clock;
grant update (token_enc, token_expires_at, status) on accounts to mama_clock;
-- The app page: seven doors and not one table.
grant execute on function page(), page_baby(text), page_sample(text), page_pause(text, boolean), page_sunday(date, text, text), page_alert_seen(bigint), page_push_due() to arya_page;
