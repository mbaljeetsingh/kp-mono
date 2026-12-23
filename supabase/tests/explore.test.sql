-- What Home's shelves, the time-of-day pages and Quick listen ask the database:
-- published_at, sung_sec, new_shabads, pick_shabads and many_ragis
-- (20261223000000_go_live_and_time_sung.sql).
--
-- Here rather than in a *.db.test.ts because the fixtures are published, and
-- one per ragi needs several ragis: rolled back, nobody's local catalogue ever
-- shows them. Their shabad ids (900001 and up) are ones BaniDB does not have,
-- and their dates are in 2100, so what the stack already holds never counts.
--
-- Run: pnpm exec supabase test db (local stack).

begin;
set local search_path = public, extensions;
create extension if not exists pgtap with schema extensions;

select plan(24);

insert into artists (name, display_name, photo_path) values
  ('kp-test A', 'Test A', null),
  ('kp-test B', 'Test B', 'b.png'),
  ('kp-test C', 'Test C', 'c.png');

insert into tracks (id, tree, url, raw_filename, artist_dir, slot_start_sec) values
  ('kp-test-a', 'ragiwise', 'https://example.test/a.mp3', 'a.mp3', 'kp-test A', 10800),   -- 3 am
  ('kp-test-b', 'ragiwise', 'https://example.test/b.mp3', 'b.mp3', 'kp-test B', 25200),   -- 7 am
  ('kp-test-c', 'ragiwise', 'https://example.test/c.mp3', 'c.mp3', 'kp-test C', null),
  ('kp-test-d', 'ragiwise', 'https://example.test/d.mp3', 'd.mp3', 'kp-test D', 82800),   -- 11 pm
  ('kp-test-e', 'ragiwise', 'https://example.test/e.mp3', 'e.mp3', null, null);           -- no ragi

-- A line of n seconds, first in the shabad.
create function pg_temp.opens(n numeric) returns jsonb language sql as
$$ select jsonb_build_array(
     jsonb_build_object('verse_id', 1, 'start', 100, 'end', 100 + n),
     jsonb_build_object('verse_id', 2, 'start', 100 + n, 'end', 400)) $$;

insert into renditions (id, track_id, start_sec, end_sec, name, name_gurmukhi, shabad_id, main_verse_id, status, line_timings) values
  ('00000000-0000-4000-8000-0000000000a1', 'kp-test-a', 100, 400, 'Line one', 'ਇਕ', 900001, 1, 'published', pg_temp.opens(15)),
  ('00000000-0000-4000-8000-0000000000a2', 'kp-test-a', 500, 900, 'Line one', 'ਇਕ', 900001, 1, 'published', pg_temp.opens(14.9)),
  ('00000000-0000-4000-8000-0000000000b1', 'kp-test-b', 100, 400, 'Line two', 'ਦੋ', 900001, 1, 'published', pg_temp.opens(60)),
  ('00000000-0000-4000-8000-0000000000c1', 'kp-test-c', 100, 400, 'Line one', 'ਇਕ', 900001, 1, 'published', pg_temp.opens(60.1)),
  ('00000000-0000-4000-8000-0000000000b2', 'kp-test-b', 500, 900, 'Other',    'ਹੋਰ', 900002, 1, 'published', null),
  ('00000000-0000-4000-8000-0000000000b3', 'kp-test-b', 900, 999, 'Other',    'ਹੋਰ', 900002, 1, 'published', null),
  ('00000000-0000-4000-8000-0000000000a3', 'kp-test-a', 900, 999, 'Other',    'ਹੋਰ', 900002, 1, 'published', null),
  ('00000000-0000-4000-8000-0000000000d1', 'kp-test-d', 7200, 7500, 'Draft',  'ਖਰੜਾ', 900001, 1, 'draft', pg_temp.opens(30));

-- One shabad from two lines, one of them spelt two ways.
insert into renditions (id, track_id, start_sec, end_sec, name, name_gurmukhi, shabad_id, main_verse_id, status, play_count) values
  ('00000000-0000-4000-8000-0000000000a4', 'kp-test-a', 1000, 1100, 'Ant',  'ਅਨਤ', 900003, 1, 'published', 9),
  ('00000000-0000-4000-8000-0000000000b4', 'kp-test-b', 1000, 1100, 'Zed',  'ਜ਼ੈਡ', 900003, 1, 'published', 1),
  ('00000000-0000-4000-8000-0000000000c4', 'kp-test-c', 1000, 1100, 'Zedd', 'ਜ਼ੈਡ', 900003, 1, 'published', 2),
  ('00000000-0000-4000-8000-0000000000e4', 'kp-test-e', 1000, 1100, 'Zed',  'ਜ਼ੈਡ', 900003, 1, 'published', 0);

-- ── when it went live ─────────────────────────────────────────────────────
select is(
  (select published_at from renditions where id = '00000000-0000-4000-8000-0000000000a1'),
  now(), 'a rendition written published is dated');
select is(
  (select published_at from renditions where id = '00000000-0000-4000-8000-0000000000d1'),
  null, 'a draft is not');

update renditions set published_at = '2100-01-01' where id = '00000000-0000-4000-8000-0000000000a1';
update renditions set status = 'draft' where id = '00000000-0000-4000-8000-0000000000a1';
update renditions set status = 'published' where id = '00000000-0000-4000-8000-0000000000a1';
select is(
  (select published_at from renditions where id = '00000000-0000-4000-8000-0000000000a1'),
  '2100-01-01'::timestamptz, 'published again, it keeps the first date');

-- As the workbench writes: a signed-in reviewer, through the grants and the
-- policies. The guard on the pipeline's columns fires first and the date must
-- survive it; a date the client sends must not.
select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub',
  (select id from auth.users where email = 'admin@kirtanplayer.com'))::text, true);
set local role authenticated;
update renditions set status = 'published', published_at = '2199-01-01'
  where id = '00000000-0000-4000-8000-0000000000d1';
reset role;
select results_eq(
  $$ select status::text, published_at from renditions
     where id = '00000000-0000-4000-8000-0000000000d1' $$,
  $$ values ('published', now()) $$,
  'publishing from the workbench dates it now, whatever date was sent');

-- ── when it was sung ──────────────────────────────────────────────────────
select is(
  (select sung_sec from shabads where id = '00000000-0000-4000-8000-0000000000a1'),
  10900, 'the slot and where the shabad starts in the recording');
select is(
  (select sung_sec from shabads where id = '00000000-0000-4000-8000-0000000000d1'),
  3600, 'past midnight it starts again from nothing');
select is(
  (select sung_sec from shabads where id = '00000000-0000-4000-8000-0000000000c1'),
  null, 'no slot, no time');

-- Back to a draft for the rest: what nobody but its owner may see.
update renditions set status = 'draft' where id = '00000000-0000-4000-8000-0000000000d1';

-- ── new_shabads ───────────────────────────────────────────────────────────
update renditions set published_at = '2100-01-03' where id = '00000000-0000-4000-8000-0000000000b1';
update renditions set published_at = '2100-01-02' where id = '00000000-0000-4000-8000-0000000000b2';
update renditions set published_at = '2100-01-04' where id = '00000000-0000-4000-8000-0000000000a2';

select results_eq(
  $$ select (n.shabad).id from new_shabads(max_rows => 2) n $$,
  $$ values ('00000000-0000-4000-8000-0000000000a2'::uuid),
            ('00000000-0000-4000-8000-0000000000b1'::uuid) $$,
  'each ragi''s newest, newest first');
select results_eq(
  $$ select distinct new_counts, new_ragis
     from new_shabads(array['2150-01-01', '2100-01-01T12:00Z', '2100-01-02T12:00Z']::timestamptz[], 2) $$,
  $$ values (array[0, 3, 2]::bigint[], array[0, 2, 2]::bigint[]) $$,
  'for each date asked, every shabad since then and each ragi once');
select results_eq(
  $$ select count(*), count(distinct (n.shabad).artist) from new_shabads(array['2150-01-01']::timestamptz[], 3) n $$,
  $$ values (3::bigint, 3::bigint) $$,
  'nothing since then still has a shelf to show');
select results_eq(
  $$ select distinct new_counts, new_ragis from new_shabads() $$,
  $$ values ('{}'::bigint[], '{}'::bigint[]) $$,
  'and no date asked is no count');
select is(
  (select count(*) from new_shabads(max_rows => 100000)) <= 50, true, 'the limit is clamped');
select is(
  (select cardinality(new_counts)
   from new_shabads(array_fill('2150-01-01'::timestamptz, array[1000]), 1)),
  10, 'and so are the dates');

-- ── pick_shabads ──────────────────────────────────────────────────────────
select results_eq(
  $$ select artist from pick_shabads(50, of_shabad => 900001) order by artist collate "C" $$,
  $$ values ('kp-test A'), ('kp-test B'), ('kp-test C') $$,
  'one each, of one shabad');
select results_eq(
  $$ select id from pick_shabads(50, of_shabad => 900001, line_min => 15, line_max => 60) order by id $$,
  $$ values ('00000000-0000-4000-8000-0000000000a1'::uuid),
            ('00000000-0000-4000-8000-0000000000b1'::uuid) $$,
  'opening on a line of 15 to 60 seconds, both ends in');
select is_empty(
  $$ select id from pick_shabads(50, of_shabad => 900002, line_min => 15) $$,
  'an untimed shabad has no first line to play');
select results_eq(
  $$ select id from pick_shabads(50, 25200, 36000, of_shabad => 900001) $$,
  $$ values ('00000000-0000-4000-8000-0000000000b1'::uuid) $$,
  'sung between two times of day; no time is not one of them');
select is_empty(
  $$ select id from pick_shabads(50, 0, 10900, of_shabad => 900001) $$,
  'and the end of one part of the day is the start of the next');

-- ── many_ragis ────────────────────────────────────────────────────────────
create temp table ragis on commit drop as
  select * from many_ragis(100, 0) where shabad_id >= 900001;

select results_eq(
  $$ select shabad_id, ragis from ragis $$,
  $$ values (900001, 3::bigint), (900003, 3::bigint) $$,
  'three ragis make many, however many recordings each has, and two do not');
select results_eq(
  $$ select name, name_gurmukhi from ragis $$,
  $$ values ('Line one'::text, 'ਇਕ'::text), ('Zedd', 'ਜ਼ੈਡ') $$,
  'known by the line most of them use, as its most played recording spells it');
select is(
  (select jsonb_agg(face -> 'photo' order by n) -> 2 from ragis, jsonb_array_elements(faces) with ordinality e (face, n)
   where shabad_id = 900001),
  'null'::jsonb, 'a ragi with no photo comes after those with one');
select is(
  (select jsonb_array_length(faces) from ragis where shabad_id = 900003),
  3, 'and a recording with no ragi on it has no face');

-- ── nobody else's drafts ──────────────────────────────────────────────────
-- Security invoker, all three: a draft is a draft whichever way it is asked for.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
create temp table seen on commit drop as
  select id from pick_shabads(50, of_shabad => 900001)
  union all select (n.shabad).id from new_shabads(max_rows => 50) n;
reset role;
select is(
  (select count(*) from seen where id = '00000000-0000-4000-8000-0000000000d1'),
  0::bigint, 'a listener is not handed a draft');
select isnt(
  (select count(*) from seen where id::text like '00000000-0000-4000-8000-%'),
  0::bigint, 'but is handed what is published');

select * from finish();
rollback;
