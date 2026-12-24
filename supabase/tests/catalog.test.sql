-- Structural guards on the catalog, for every migration still to come.
--
-- Supabase's default privileges hand anon and authenticated rights on every
-- new object in public: a table arrives with TRUNCATE, TRIGGER, REFERENCES and
-- MAINTAIN (authz.sql's "residue"), a function with EXECUTE for PUBLIC. A
-- migration that forgets its revoke-then-grant, its `enable row level
-- security` or its `security_invoker` ships that default to production, and
-- nothing in the app notices: the permission matrix
-- (packages/api/src/permissions.db.test.ts) asks only about the objects it
-- knows. These ask about every object, so a NEW offender fails here.
--
-- Each check is an exact set: what holds today, named. An exception is listed
-- by name with its reason, never marked todo, which would swallow the next
-- offender along with it.
--
-- Run: pnpm exec supabase test db (local stack). Read-only; the transaction,
-- pgtap included, is rolled back.

begin;
-- Unqualified, deterministic names for regprocedure::text, and pgTAP itself.
set local search_path = public, extensions;
create extension if not exists pgtap with schema extensions;

select plan(5);

-- 1. RLS on every table. A table without it is readable and writable by
--    whatever the default grants left anon and authenticated.
select is_empty(
  $$
    select c.relname::text
    from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  $$,
  'every table in public has row level security enabled'
);

-- 2. A definer function runs as its owner; without a pinned search_path a
--    caller's temp schema can shadow the tables it names. functions.sql pins
--    '' on all of them, and private (the triggers' helpers) is held to it too.
select is_empty(
  $$
    select p.oid::regprocedure::text
    from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and p.prosecdef
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}')) cfg
        where cfg like 'search_path=%'
      )
  $$,
  'every SECURITY DEFINER function sets search_path'
);

-- 3. What anon can call, by signature, so a new overload of an allowed name
--    fails too. has_function_privilege counts the PUBLIC grant every new
--    function starts with, which is the one migrations forget.
select set_eq(
  $$
    select p.oid::regprocedure::text
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  $$,
  array[
    -- Meant for anon: the player works signed out.
    'artist_counts()',
    'artist_directory()',
    -- The renditions read policy applies to anon and calls it, and EXECUTE is
    -- checked for whoever runs the query (function_execute_grants.sql).
    'authorize(app_permission)',
    'many_ragis(integer,integer)',
    'new_shabads(timestamp with time zone[],integer)',
    'pick_shabads(integer,integer,integer,integer,numeric,numeric)',
    'random_shabads(integer)',
    'register_play(uuid)',
    'search_shabads(text,text,text,integer,integer)',
    -- search_shabads runs as whoever searches, and calls it.
    'roman_sound(text)',

    -- Trigger functions: executable by PUBLIC, but Postgres refuses to call a
    -- trigger function outside a trigger and PostgREST does not expose one,
    -- so the grant reaches nothing. Listed so the set stays exact.
    'handle_new_user()',
    'maybe_promote()',
    'requeue_alignment_on_recut()',
    'set_playlist_item_position()',
    'touch_updated_at()'
  ]::text[],
  'anon can execute exactly the allowlisted public functions'
);

-- 4. A view runs as its owner unless it says otherwise, past every RLS policy
--    on the tables it reads: one without security_invoker shows anon every
--    draft (views.sql). Read as a boolean: shabads says 'on', playlist_shabads
--    'true'.
select set_eq(
  $$
    select c.relname::text
    from pg_class c
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('v', 'm')
      and not coalesce(
        (select o.option_value::boolean
         from pg_options_to_table(c.reloptions) o
         where o.option_name = 'security_invoker'),
        false
      )
  $$,
  array[
    -- Deliberately privileged: its rendition counts must include other
    -- people's drafts, or two taggers segment the same recording; no anon
    -- grant (views.sql, recordings_recent_activity.sql).
    'recordings',
    -- The auto-publish trial's report: anon and authenticated have no access;
    -- only service_role keeps select (rejected_scan_drafts.sql).
    'scan_draft_outcomes'
  ]::text[],
  'every view in public is security_invoker, bar the allowlisted ones'
);

-- 5. RLS polices rows, not these: TRUNCATE empties a table past every policy,
--    and the default privileges grant all four on every new table.
select is_empty(
  $$
    select format('%s %s %s', r.role, priv.p, c.relname)
    from pg_class c
    cross join (values ('anon'), ('authenticated')) r (role)
    cross join (values ('TRUNCATE'), ('TRIGGER'), ('REFERENCES'), ('MAINTAIN')) priv (p)
    where c.relnamespace = 'public'::regnamespace
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege(r.role, c.oid, priv.p)
  $$,
  'anon and authenticated hold no TRUNCATE, TRIGGER, REFERENCES or MAINTAIN in public'
);

select * from finish();
rollback;
