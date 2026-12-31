-- Where the apps are told a recording plays from: tracks.url, with the base
-- audio_base_urls gives its tree (20261231000000_audio_base_urls.sql).
--
-- Asked as a listener, signed out and signed in, because the view runs as
-- whoever is listening: asked as postgres, these pass while every list on every
-- phone is an error. And `shabads` is written out whole each time it changes: a
-- copy taken from an older migration loses the join, and nothing else notices.
--
-- Run: pnpm exec supabase test db (local stack).

begin;
set local search_path = public, extensions;
create extension if not exists pgtap with schema extensions;

select plan(13);

-- The real rows. One spelled wrong moves nothing; one a folder short or long points at
-- files that are not there; and nothing says so. Right, it begins every address of its
-- tree, and none of another's.
select is_empty(
  $$select distinct b.tree from audio_base_urls b join tracks t
    on starts_with(t.url, b.crawled_from) <> (t.tree = b.tree)$$,
  'each base begins every address of its tree, and none of another');

-- From here its own, so that moving the real one fails nothing.
delete from audio_base_urls;
insert into audio_base_urls (tree, crawled_from, plays_from) values
  ('ragiwise', 'https://sgpc.net/ragiwise/', 'https://plays.test/audio/'),
  -- Wide enough to begin the addresses of the other trees too.
  ('daywise', 'https://sgpc.net/', 'https://wider.test/');

insert into tracks (id, tree, url, raw_filename) values
  ('kp-test-moved', 'ragiwise', 'https://sgpc.net/ragiwise/Bhai%20A/A%20%288.00%20am%29.mp3', 'a.mp3'),
  ('kp-test-elsewhere', 'ragiwise', 'https://example.test/ragiwise/a.mp3', 'e.mp3'),
  ('kp-test-stayed', 'puratan', 'https://sgpc.net/puratanlkirtan/Bhai%20B/b.mp3', 'b.mp3');

insert into renditions (id, track_id, start_sec, end_sec, name, name_gurmukhi, shabad_id, main_verse_id, status) values
  ('00000000-0000-4000-8000-0000000000f1', 'kp-test-moved', 100, 400, 'Moved', 'ਇਕ', 900001, 1, 'published'),
  ('00000000-0000-4000-8000-0000000000f2', 'kp-test-elsewhere', 100, 400, 'Elsewhere', 'ਦੋ', 900002, 1, 'published'),
  ('00000000-0000-4000-8000-0000000000f3', 'kp-test-stayed', 100, 400, 'Stayed', 'ਤਿਨ', 900003, 1, 'published');

insert into playlists (id, user_id, name)
  select '00000000-0000-4000-8000-0000000000f4', id, 'kp-test' from auth.users
  where email = 'admin@kirtanplayer.com';
insert into playlist_items (playlist_id, rendition_id) values
  ('00000000-0000-4000-8000-0000000000f4', '00000000-0000-4000-8000-0000000000f1');

-- ── signed out ────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
create temp table signed_out on commit drop as
  select track_id, url from shabads where track_id like 'kp-test-%';
reset role;

select is(
  (select count(*) from signed_out), 3::bigint,
  'each is listed once, though another tree''s base begins it as well');
select is(
  (select url from signed_out where track_id = 'kp-test-moved'),
  'https://plays.test/audio/Bhai%20A/A%20%288.00%20am%29.mp3',
  'a tree with a base plays from it, under the same path');
select is(
  (select url from signed_out where track_id = 'kp-test-elsewhere'),
  'https://example.test/ragiwise/a.mp3',
  'but not a file the crawl has found somewhere else');
select is(
  (select url from signed_out where track_id = 'kp-test-stayed'),
  'https://sgpc.net/puratanlkirtan/Bhai%20B/b.mp3',
  'and a tree with no base plays from where the crawl found it');

-- ── signed in ─────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub',
  (select id from auth.users where email = 'admin@kirtanplayer.com'))::text, true);
set local role authenticated;
create temp table signed_in on commit drop as
  select url from playlist_shabads where track_id = 'kp-test-moved';
reset role;

select is(
  (select url from signed_in),
  'https://plays.test/audio/Bhai%20A/A%20%288.00%20am%29.mp3',
  'from a playlist too');

-- ── moving it, and moving it back ─────────────────────────────────────────
update audio_base_urls set plays_from = 'https://moved.test/' where tree = 'ragiwise';
set local role anon;
create temp table after_edit on commit drop as
  select url from shabads where track_id = 'kp-test-moved';
reset role;
select is(
  (select url from after_edit),
  'https://moved.test/Bhai%20A/A%20%288.00%20am%29.mp3',
  'one edit moves every recording of the tree');

delete from audio_base_urls;
set local role anon;
create temp table after_delete on commit drop as
  select url from shabads where track_id = 'kp-test-moved';
reset role;
select is(
  (select url from after_delete),
  'https://sgpc.net/ragiwise/Bhai%20A/A%20%288.00%20am%29.mp3',
  'with the row gone it is still listed, at the address the crawl found');

-- ── who may move it ───────────────────────────────────────────────────────
insert into audio_base_urls (tree, crawled_from, plays_from) values
  ('ragiwise', 'https://sgpc.net/ragiwise/', 'https://plays.test/audio/');

create function pg_temp.tries(who text, what text) returns text language plpgsql as $$
begin
  execute format('set local role %I', who);
  execute what;
  reset role;
  return 'allowed';
exception when insufficient_privilege then
  return 'refused';
end $$;

select is(
  (select string_agg(who || ' ' || pg_temp.tries(who, what), ', ' order by who, what)
   from unnest(array['anon', 'authenticated', 'service_role']) who,
        unnest(array[
          $$delete from audio_base_urls$$,
          $$insert into audio_base_urls values ('daywise', 'https://a.test/', 'https://b.test/')$$,
          $$update audio_base_urls set plays_from = 'https://elsewhere.test/'$$
        ]) what),
  'anon refused, anon refused, anon refused, '
  'authenticated refused, authenticated refused, authenticated refused, '
  'service_role refused, service_role refused, service_role refused',
  'nobody can add, change or remove a base through the API');
select is(
  (select plays_from from audio_base_urls), 'https://plays.test/audio/', 'and nothing changed');

-- ── a slip of the keyboard ────────────────────────────────────────────────
select throws_ok(
  $$update audio_base_urls set plays_from = 'https://plays.test/audio'$$,
  '23514', null, 'a base without its last slash is refused');
select throws_ok(
  $$update audio_base_urls set plays_from = 'http://plays.test/audio/'$$,
  '23514', null, 'and so is plain http');
select throws_ok(
  $$update audio_base_urls set plays_from = 'https://https://plays.test/audio/'$$,
  '23514', null, 'and one pasted after an https:// already there');

select * from finish();
rollback;
