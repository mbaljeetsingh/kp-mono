-- When a shabad went live, when it was sung, and three ways to explore.
--
-- Home could ask for the newest and the most played, and both had stopped
-- working. `created_at` is when a row was drafted, not when it went live: on
-- 23 December 2026 1,543 drafts from October and November were published in an
-- afternoon, and "Recently added" listed them below everything drafted since.
-- And the archive says what time of day each recording was made, which no list
-- could be asked for.

-- ── when it went live ─────────────────────────────────────────────────────
-- The first time only. Taking a rendition down to fix it and publishing it
-- again is not news, and if it were, anyone who can publish could put theirs
-- back on top.

alter table renditions add column published_at timestamptz;

comment on column renditions.published_at is
  'When it first went live. Set by renditions_stamp_published_at and by nothing '
  'else; kept when it is unpublished and published again. Null until then.';

-- What was live before this column, as near as the row can say. The scan and
-- the workbench publish about when they write, so created_at. The drafts
-- refresh_drafts.py published were weeks old, and their verdict names the run
-- that did it (`refreshed`): updated_at is when it wrote them, except that a
-- play moves updated_at too (register_play updates the row), so a run's rows
-- all take the earliest among them. One the run gave new edges and left waiting
-- was published by a person after, and its own updated_at is the nearest there is.
--
-- With the touch trigger off: filling a column in is not an edit, and it would
-- move the updated_at these dates are read from. No other trigger on the table
-- looks at this column.
alter table renditions disable trigger renditions_touch_updated_at;

update renditions r
set published_at = live.since
from (
  select
    id,
    case
      when scan_verdict ->> 'refreshed' is null then created_at
      when scan_verdict ->> 'published' = 'true' then
        min(updated_at) over (partition by scan_verdict ->> 'refreshed', scan_verdict ->> 'published')
      else updated_at
    end as since
  from renditions
  where status = 'published'
) live
where live.id = r.id;

alter table renditions enable trigger renditions_touch_updated_at;

create function private.stamp_published_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_published_at() from public, anon, authenticated;

-- Named to fire after renditions_keep_pipeline_columns (row triggers run in
-- name order): that one puts the column back as it was on anything a person
-- writes, and this must have the last word, or nothing published from the
-- workbench would ever get a date.
create trigger renditions_stamp_published_at
  before insert or update of status on renditions
  for each row execute function private.stamp_published_at();

comment on function private.stamp_published_at() is
  'Sets published_at the first time a rendition is published, and never again.';

-- A fifth column people do not write (20261210000000_renditions_pipeline_columns.sql,
-- the rest verbatim): a draft carrying a date years ahead would sit on top of
-- "new" for good once a reviewer published it.
create or replace function private.keep_pipeline_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.line_timings := null;
    new.play_count := 0;
    new.source := 'manual';
    new.scan_verdict := null;
    new.published_at := null;
  else
    new.line_timings := old.line_timings;
    new.play_count := old.play_count;
    new.source := old.source;
    new.scan_verdict := old.scan_verdict;
    new.published_at := old.published_at;
  end if;
  return new;
end;
$$;

comment on function private.keep_pipeline_columns() is
  'Resets line_timings, play_count, source, scan_verdict and published_at on a '
  'rendition written by anon or authenticated: those columns are not people''s.';

-- For "newest first", which is paged. A publish run or a transaction gives many
-- rows one date, so the id is in the order too: without it two pages can repeat
-- a row and skip another.
create index renditions_published_at_idx
  on renditions (published_at desc nulls last, id)
  where status = 'published';

-- ── the read surfaces ─────────────────────────────────────────────────────
-- `create or replace` may only append columns, so the new ones go last; the
-- rest is 20261001030000_rendition_gurmukhi_names.sql verbatim, options and all.

create or replace view shabads
with (security_invoker = on) as
select
  r.id, r.name, r.start_sec, r.end_sec,
  r.end_sec - r.start_sec as duration_sec,
  r.shabad_id, r.main_verse_id, r.line_timings,
  r.raag, r.taal, r.play_count, r.created_at,
  t.id as track_id, t.url, t.tree,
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
where r.status = 'published' and t.missing_since is null;

comment on column shabads.sung_sec is
  'When it was sung, in seconds after midnight at Sri Harimandir Sahib: the '
  'recording''s slot plus where the shabad starts in it. Null with no slot. '
  'The slot is the timetable''s, so good to a few minutes.';

-- Its sh.* is expanded when it is created, so it has to be created again.
drop view playlist_shabads;

create view playlist_shabads with (security_invoker = true) as
select sh.*, i.playlist_id, i.position, i.added_at
from playlist_items i
join shabads sh on sh.id = i.rendition_id;

revoke all on playlist_shabads from anon, authenticated;
grant select on playlist_shabads to authenticated;

comment on view playlist_shabads is
  'A playlist''s renditions with everything a row needs. sh.* is expanded '
  'when the view is created, not when it is read: drop and recreate this '
  'view whenever `shabads` gains a column, or playlists will not see it.';

-- ── three ways to explore ─────────────────────────────────────────────────
-- Functions because PostgREST can ask for none of these: one per ragi, a random
-- order, a count of ragis. All three read the view and are security invoker,
-- like `random_shabads`, so its published filter and the renditions policy both
-- still apply; and all clamp what they are asked for, being called from the browser.

-- The newest shabad of each ragi, newest first. One each, because recordings
-- are tagged a ragi's set at a time: without it the shelf is one voice.
--
-- With it, on every row, how many shabads by how many ragis went live after
-- each date in `since`, in that order. Several dates because the heading takes
-- the first that has anything: your last visit, today, this week. Asking one at
-- a time was up to three requests before Home could name its first shelf. Ten
-- at most: each is a count of its own over everything live.
--
-- The rows are not cut to any of them: the ragis with something new come first
-- anyway, and a quiet week still has a shelf to show.
create function new_shabads(since timestamptz[] default '{}', max_rows int default 12)
returns table (shabad public.shabads, new_counts bigint[], new_ragis bigint[])
stable
set search_path = '' as $$
  with latest as (
    select distinct on (s.artist) s.id, s.published_at
    from public.shabads s
    order by s.artist, s.published_at desc nulls last, s.id
  ),
  shelf as (
    select l.id, l.published_at
    from latest l
    order by l.published_at desc nulls last, l.id
    limit least(greatest(coalesce(max_rows, 12), 1), 50)
  ),
  counted as (
    select
      coalesce(array_agg(c.shabads order by c.n), '{}') as shabads,
      coalesce(array_agg(c.ragis order by c.n), '{}') as ragis
    from (
      select d.n, count(s.id) as shabads, count(distinct s.artist) as ragis
      from unnest(since[1:10]) with ordinality as d (since, n)
      left join public.shabads s on s.published_at > d.since
      group by d.n
    ) c
  )
  select s, c.shabads, c.ragis
  from shelf
  join public.shabads s on s.id = shelf.id
  cross join counted c
  order by shelf.published_at desc nulls last, shelf.id;
$$ language sql;

comment on function new_shabads(timestamptz[], int) is
  'Each ragi''s newest shabad, newest first, and on every row how many shabads '
  'by how many ragis went live after each date in `since`. For Home''s first shelf.';

-- One shabad each from ragis picked at random: of a time of day, of one shabad,
-- or of everything. Every filter is optional.
--
-- `line_min` and `line_max` ask for a first sung line that long, in seconds:
-- Quick listen plays that line and nothing else, and what is a good length is
-- @kp/core's to say. The first timing, not the title's line: a ragi often opens
-- on another one.
--
-- Volatile for the reason `random_shabads` is: a stable function may be
-- answered once and reused.
create function pick_shabads(
  how_many int default 10,
  sung_from int default null,
  sung_to int default null,
  of_shabad int default null,
  line_min numeric default null,
  line_max numeric default null
)
returns setof public.shabads
volatile
set search_path = '' as $$
  select s.*
  from (
    select distinct on (c.artist) c.id
    from public.shabads c
    where (sung_from is null or c.sung_sec >= sung_from)
      and (sung_to is null or c.sung_sec < sung_to)
      and (of_shabad is null or c.shabad_id = of_shabad)
      and (line_min is null or (c.line_timings -> 0 ->> 'end')::numeric
        - (c.line_timings -> 0 ->> 'start')::numeric >= line_min)
      and (line_max is null or (c.line_timings -> 0 ->> 'end')::numeric
        - (c.line_timings -> 0 ->> 'start')::numeric <= line_max)
    order by c.artist, random()
  ) one_each
  join public.shabads s on s.id = one_each.id
  order by random()
  limit least(greatest(coalesce(how_many, 10), 1), 50);
$$ language sql;

comment on function pick_shabads(int, int, int, int, numeric, numeric) is
  'One shabad each from ragis picked at random, optionally sung between two '
  'times of day, of one shabad, or opening on a line of a given length. For '
  'Quick listen and Home''s "Sung at this hour".';

-- Shabads at least three ragis have sung, the most sung first: what each is
-- known by, how many ragis, and six of them for the card.
--
-- Two ragis tagged one shabad from different lines now and then, so it goes by
-- the line most of them use, the most played of those when two are used as often,
-- and both scripts come from that one recording. The shabad's own page picks its
-- heading by the same rule (@kp/core's knownBy): a card must not open a page that
-- names another line. The six are mixed by shabad: by name, nearly every card
-- opened with Bhai Amandeep Singh.
create function many_ragis(max_rows int default 12, page_from int default 0)
returns table (shabad_id int, name text, name_gurmukhi text, ragis bigint, faces jsonb)
stable
set search_path = '' as $$
  with sung as (
    select s.shabad_id, count(distinct s.artist) as ragis
    from public.shabads s
    where s.shabad_id is not null
    group by s.shabad_id
    having count(distinct s.artist) >= 3
    order by count(distinct s.artist) desc, s.shabad_id
    limit least(greatest(coalesce(max_rows, 12), 1), 100)
    offset greatest(coalesce(page_from, 0), 0)
  )
  select sung.shabad_id, line.name, line.name_gurmukhi, sung.ragis, six.faces
  from sung
  cross join lateral (
    select s.name, s.name_gurmukhi
    from public.shabads s
    where s.shabad_id = sung.shabad_id
    order by
      count(*) over (partition by coalesce(s.name_gurmukhi, s.name)) desc,
      s.play_count desc,
      s.id
    limit 1
  ) line
  cross join lateral (
    select jsonb_agg(
      jsonb_build_object('name', f.artist_display, 'photo', f.artist_photo)
      order by f.no_photo, f.mixed
    ) as faces
    from (
      select distinct
        s.artist_display,
        s.artist_photo,
        s.artist_photo is null as no_photo,
        md5(s.shabad_id::text || s.artist) as mixed
      from public.shabads s
      -- A recording with no ragi on it is not one of them; the count leaves it out too.
      where s.shabad_id = sung.shabad_id and s.artist is not null
      order by no_photo, mixed
      limit 6
    ) f
  ) six
  order by sung.ragis desc, sung.shabad_id;
$$ language sql;

comment on function many_ragis(int, int) is
  'Shabads sung by three ragis or more, most ragis first: the line they are '
  'known by in both scripts, the count, and up to six ragis ({name, photo}), '
  'those with a photo first.';

revoke all on function new_shabads(timestamptz[], int) from public, anon, authenticated;
revoke all on function pick_shabads(int, int, int, int, numeric, numeric)
  from public, anon, authenticated;
revoke all on function many_ragis(int, int) from public, anon, authenticated;
grant execute on function new_shabads(timestamptz[], int) to anon, authenticated;
grant execute on function pick_shabads(int, int, int, int, numeric, numeric)
  to anon, authenticated;
grant execute on function many_ragis(int, int) to anon, authenticated;
