-- The base URL recordings play from becomes a setting: one row to edit.
--
-- On 30 December 2026 every file under sgpc.net/ragiwise/ was answering 503:
-- 1,826 of the 1,848 live shabads, in the app and in every browser. SGPC's own
-- site plays the same files, under the same path, from
-- kirtan.sgpc.net/api/ragi-audio.php/. Puratan files have not moved.
--
-- In the database, because the apps take each address from the `shabads` view.
-- A base built into an app reaches a phone only with an update; this reaches
-- the ones already installed the next time they load a list. The player saves
-- its queue with the addresses in it, so one saved before the change, Next
-- included, stays silent until a different shabad is played from a list. A
-- download keeps its address too: an app without sameRecording (@kp/core) plays
-- it from the Downloaded tab, and streams it when pressed in any other list.
--
-- Not in `tracks.url`: that is where the crawl found the file, and the weekly
-- seed writes it again, which would undo this.
--
-- To move the audio again, edit plays_from. To go back to where the crawl found
-- it, delete the row. Do that if sgpc.net/ragiwise/ answers again: it plays in a
-- browser on any site, while this address answers 403 to one on another site, so
-- with this row the app plays and kirtanplayer.com does not.

create table audio_base_urls (
  -- One row for a tree at most, so the join below can never repeat a shabad.
  tree         source_tree primary key,
  crawled_from text not null,
  plays_from   text not null,
  -- A base typed without its last slash, as plain http, or pasted after an
  -- https:// already there would silence every phone at once.
  constraint audio_base_urls_are_bases check (
    crawled_from ~ '^https://([A-Za-z0-9._~%:-]+/)+$'
    and plays_from ~ '^https://([A-Za-z0-9._~%:-]+/)+$'
  )
);

comment on table audio_base_urls is
  'Where a tree''s recordings play from, when that is not where the crawl found '
  'them. Edit plays_from and every phone follows; delete the row to go back to '
  'tracks.url. The owner''s to change, never the API''s.';
comment on column audio_base_urls.crawled_from is
  'How tracks.url begins for these recordings.';
comment on column audio_base_urls.plays_from is
  'What the apps are given in its place. The rest of the path is kept.';

insert into audio_base_urls (tree, crawled_from, plays_from) values
  ('ragiwise', 'https://sgpc.net/ragiwise/', 'https://kirtan.sgpc.net/api/ragi-audio.php/');

alter table audio_base_urls enable row level security;
create policy "anyone can read audio base urls"
  on audio_base_urls for select using (true);

-- Read by all, because the view runs as whoever is listening: without this
-- grant every list in the apps is an error. Written by none of them, the jobs'
-- service key included, because it decides what every phone plays.
revoke all on audio_base_urls from anon, authenticated, service_role;
grant select on audio_base_urls to anon, authenticated, service_role;

-- 20261223000000_go_live_and_time_sung.sql verbatim, options and all, but for
-- `url` and the join it needs. playlist_shabads selects from this view, and
-- gains no column, so it follows.
create or replace view shabads
with (security_invoker = on) as
select
  r.id, r.name, r.start_sec, r.end_sec,
  r.end_sec - r.start_sec as duration_sec,
  r.shabad_id, r.main_verse_id, r.line_timings,
  r.raag, r.taal, r.play_count, r.created_at,
  t.id as track_id,
  coalesce(b.plays_from || substr(t.url, length(b.crawled_from) + 1), t.url) as url,
  t.tree,
  -- The rendition's own artist wins; the file's directory is the fallback.
  coalesce(r.artist, t.artist_dir) as artist,
  coalesce(a.display_name, r.artist, t.artist_dir) as artist_display,
  a.photo_path as artist_photo,
  t.date,
  r.name_gurmukhi,
  r.published_at,
  -- The recording's slot is in its file name; where the shabad starts in the
  -- file is added because a day's recording runs from 2 am to 10:30 pm.
  ((t.slot_start_sec + r.start_sec)::int % 86400) as sung_sec
from renditions r
join tracks t on t.id = r.track_id
left join artists a on a.name = coalesce(r.artist, t.artist_dir)
-- A left join, on how the address begins: a tree with no row here, or a file the
-- crawl has since found somewhere else, plays from tracks.url.
left join audio_base_urls b on b.tree = t.tree and starts_with(t.url, b.crawled_from)
where r.status = 'published' and t.missing_since is null;

comment on column shabads.url is
  'Where the recording plays from: tracks.url, with the base that '
  'audio_base_urls gives its tree.';
