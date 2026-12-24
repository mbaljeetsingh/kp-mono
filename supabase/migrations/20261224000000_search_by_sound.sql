-- Search finds a line typed in English the way people spell it.
--
-- The words were compared with BaniDB's roman as it stands, which nobody types: our
-- own titles say `Man Bairagi` where it has `man bairaagee`, and people write
-- `kirtan` and `satgur` for its `keeratan` and `satigur`. So a shabad was found by
-- its title, or by BaniDB's spelling of a line, and by nothing else.
--
-- Now both sides are read for how they sound. The rule is here only: a line's sound
-- is a generated column, so every row already held gets it, nothing refills it and
-- it cannot drift from the line. Our titles need no rule of their own, because
-- everything prettyShabadName changes in a spelling is lost in its sound.

-- How a roman spelling sounds, roughly: a word for each word with a letter in it.
--
-- `waheguru`, `Vahiguru` and `vaahiguroo` are all `vaiguru`. It only has to bring
-- spellings together; how near two of them are is measured in the search.
create function roman_sound(roman text) returns text
immutable strict parallel safe
set search_path = '' as $$
declare
  -- Cut first: anyone can call this, and over some long texts normalize runs for minutes,
  -- past any timeout. No line has more than 150 letters.
  -- Then accents come off their letters, or `Nānak` would be a nak. BaniDB's R, for ੜ,
  -- is an r as in our titles: hardly anyone types it as a d.
  sound text := lower(normalize(left(roman, 500), nfd));
begin
  -- The rahau marker is a label, which our titles leave out too. As a word it would be
  -- what `raho` finds, in hundreds of lines. It always follows a verse bar.
  sound := regexp_replace(sound, '\|\s*rahaau\M.*', '');
  -- Letters only: a verse bar, a verse number and the brackets of (n) say nothing.
  sound := btrim(regexp_replace(regexp_replace(sound, '[^a-z\s]+', '', 'g'), '\s', ' ', 'g'));
  -- `gambhir` is ga(n)bheer: BaniDB has no m before a b or a p.
  sound := regexp_replace(sound, 'm(?=[bp])', 'n', 'g');
  -- `gyan` is giaan and `chaw` is chau, but not the y of yaar or the w of waheguru.
  sound := regexp_replace(sound, '\Yy', 'i', 'g');
  sound := regexp_replace(sound, 'w(?![aeiou])', 'u', 'g');
  -- Nor is either a v in `swami` and `dvar`, which BaniDB has as suaamee and dhuaar, and
  -- where the Gurmukhi has a half letter as savaiaamee.
  sound := regexp_replace(sound, '(\m[^aeiou\s]h?|[ds]h?)[vw]', '\1u', 'g');
  sound := regexp_replace(sound, 'avaia+(?=[b-z])', 'ua', 'g');
  -- One letter for the ones people swap, and three vowels.
  sound := translate(sound, 'wqzfbeo', 'vkjpviu');
  -- `bhai` is bhaiee, `jai` is je. Before h goes, or saahib would be a siv as well.
  sound := regexp_replace(sound, 'a+(?=[iu])', '', 'g');
  -- Aspirates, as in sabadh, but not the h a word opens on: `har` is not ar.
  sound := regexp_replace(sound, '\Yh', '', 'g');
  -- `amrit` is a(n)mirat and `trishna` tirasanaa: BaniDB has that vowel before the r.
  sound := regexp_replace(sound, '([^aiur ])r+i+(?=[^aiu ])', '\1ir', 'g');
  -- One of each doubled letter, and of each space. Not '([a-z])\1+': a back-reference takes
  -- seconds over a few thousand letters with no space, and anyone can call this.
  select string_agg(letter, '' order by place) into sound
  from (
    select letter, place, lag(letter) over (order by place) as before
    from string_to_table(sound, null) with ordinality as l (letter, place)
  ) letters
  where letter is distinct from before;
  return coalesce(sound, '');
end;
$$ language plpgsql;

comment on function roman_sound(text) is
  'A roman spelling reduced to how it sounds. shabad_lines.sound is stored from it, and '
  'replacing it leaves the rows as they are: a migration that does also has to recompute '
  'them, with alter column sound set expression.';

-- The search runs as whoever searches, and a generated column as whoever inserts.
revoke all on function roman_sound(text) from public, anon, authenticated, service_role;
grant execute on function roman_sound(text) to anon, authenticated, service_role;

alter table shabad_lines
  add column sound text not null generated always as (public.roman_sound(roman)) stored;

-- The same page of recordings, then the ones with a line that only sounds like what
-- was typed, nearest first. What the letters and the text as typed find is unchanged,
-- and it is still security invoker, so the view's published filter applies.
--
-- `script` is 'pa', 'en', or 'sound' for English that is also compared by its sound. An
-- app from before this asks for 'en' and gets the page it always got: it lists a
-- recording titled by the matched line above the rest, which would put what only sounds
-- like the term over the line that was typed. And a database from before this reads
-- 'sound' as 'en', so it does not matter which of the two is updated first.
--
-- Dropped rather than replaced: it also returns how near a line is and which of its
-- words sound like the term, since only the rule that matched them can say.
drop function search_shabads(text, text, text, int, int);

create function search_shabads(
  letters text,
  words text,
  script text,
  page_from int default 0,
  page_size int default 50
)
returns table (
  shabad public.shabads,
  verse_id int,
  gurmukhi text,
  gurmukhi_keys text,
  roman text,
  -- 3 when a line opens on the letters, 2 when it holds them or the text as typed,
  -- as a title or a ragi does, and up to 1 for how alike the words sound.
  nearness real,
  -- Counting from 0 the words with a letter in them, and only for a match by sound.
  first_word int,
  last_word int
)
stable
set search_path = '' as $$
  with asked as (
    select
      regexp_replace(letters, '([\\%_])', '\\\1', 'g') as initials,
      '%' || regexp_replace(words, '([\\%_])', '\\\1', 'g') || '%' as pattern,
      case
        -- Three letters are initials: as text, `sat` is every line with satigur in it.
        when script = 'sound' and length(words) >= 4
          -- `gur-updesh` is two words. No line is this long, and a pattern is built from it.
          then left(translate(words, '-', ' '), 150)
      end as spelled
  ),
  readings as (
    -- One, but for the two spellings that stand for more than one sound: the w that is a u
    -- in `swami` is av in `swaria`, with one of each in `dasve dwar`, and the m that is a
    -- nasal in `gambhir` ends a word in `parampad`.
    select public.roman_sound(r.spelled) as sound, min(r.place) as place
    from
      asked a
      cross join lateral (
        values
          (1, a.spelled),
          (2, regexp_replace(a.spelled, '(\m[^aeiou\s]h?|[ds]h?)[vw]', '\1av', 'gi')),
          (3, regexp_replace(a.spelled, '(\Y[ds]h?)[vw]', '\1av', 'gi')),
          (4, regexp_replace(a.spelled, 'm([bp])', 'm \1', 'gi'))
      ) r (place, spelled)
    group by 1
  ),
  wanted as materialized (
    select
      r.*,
      -- What a line must have before it is compared: the consonants of the term in order,
      -- from where a word begins (`\m`). Between two of them there may be what one spelling
      -- has and another has not: vowels, a space, an h, a nasal n, the same letter again.
      -- So `sat sangat` finds satasa(n)gat, and `gurupadesh` finds gur upadhes.
      '\m' || case
        -- Without a vowel, or one letter over and over, it is first letters: `hhhh`.
        when l.letters !~ '[aiu]' or length(l.letters) < 2 then null
        when length(c.consonants) >= 3 then
          regexp_replace(
            regexp_replace(c.consonants, '(.)(?=.)', '\1[aiunh \1]*', 'g'),
            '^[aiu]', '[aiu]'
          )
        -- One or two are in too many lines to go by, so then the vowels count too.
        else regexp_replace(l.letters, '(.)(?=.)', '\1[nh \1]*', 'g')
      end as sounds_like,
      -- The term itself, as BaniDB may have it: between two consonants typed together it often
      -- writes a vowel (`krodh` is karodh, `satgur` satigur) or a space, between two words
      -- perhaps no space, and a nasal before any consonant that follows a vowel.
      '\m' || replace(
        regexp_replace(
          regexp_replace(translate(r.sound, ' ', '_'), '([aiu])(?=[^aiu_])', '\1n?', 'g'),
          '([^aiu_?])(?=[^aiu_?])', '\1(?:[ai]*| )', 'g'
        ),
        '_', '[ai]* ?'
      ) || '\M' as itself
    from
      readings r
      cross join lateral (
        -- Without what a line may lack: an n that no vowel follows, since `sanjha` is
        -- saajhaa, a space, and the h of any word but the first. `maan` keeps its n: it
        -- would be every word on ma.
        select
          regexp_replace(
            ltrim(
              case
                when r.sound ~ '^[^aiu ]?[aiu]+ ?n$' then r.sound
                else regexp_replace(r.sound, 'n(?![aiu])', '', 'g')
              end
            ),
            ' h?', '', 'g'
          ) as letters
      ) l
      cross join lateral (
        -- A vowel it opens on counts as one: `amrit` is not moorat.
        select
          left(l.letters, 1) || regexp_replace(substr(l.letters, 2), '[aiu]+', '', 'g') as consonants
      ) c
  ),
  recorded as (
    select
      s.id,
      s.shabad_id,
      s.main_verse_id,
      s.play_count,
      coalesce(
        case
          when script = 'pa' then s.name_gurmukhi ilike a.pattern
          else s.name ilike a.pattern or s.artist_display ilike a.pattern
        end,
        false
      ) as named
    from
      public.shabads s
      cross join asked a
  ),
  matched as (
    select
      l.shabad_id,
      l.verse_id,
      t.typed,
      w.sound,
      w.place,
      e.itself,
      e.alike,
      -- Being alike counts letters in threes, so for one vowel more karodh is only 0.38
      -- like `krodh`. It is the same word, and comes before one that is not.
      case when e.itself then greatest(e.alike, 0.75) else e.alike end as heard
    from
      public.shabad_lines l
      cross join asked a
      cross join wanted w
      cross join lateral (
        select case when script = 'pa' then l.letters_pa else l.letters_en end as initials
      ) i
      cross join lateral (
        select
          case
            when a.initials <> '' and i.initials like a.initials || '%' then 3
            when a.initials <> '' and i.initials like '%' || a.initials || '%' then 2
            when length(words) >= 4 and case
              when script = 'pa' then l.gurmukhi like a.pattern or l.gurmukhi_keys like a.pattern
              else l.roman ilike a.pattern
            end then 2
          end::real as typed
      ) t
      cross join lateral (
        select
          l.sound ~ w.itself as itself,
          -- How alike the term is to the run of words in the line that is most like it.
          extensions.strict_word_similarity(w.sound, l.sound) as alike
      ) e
    where t.typed is not null
      -- A line of one word is a label, and `pauRee ||` sounds like poore.
      or (l.sound ~ w.sounds_like and l.sound like '% %')
  ),
  best as (
    select distinct on (m.shabad_id) m.*
    from matched m
    -- Once a line has the term itself, only the first reading that has: `swad` is suaadh,
    -- and as the savaadh it could also be it would be every sabadh. Till then they all
    -- count: `swarag` is surag, which a line that is a little like savarag is not to hide.
    -- Nor is one of a shabad with no recording to show, so those have no say.
    where m.place = coalesce(
      (
        select min(n.place)
        from matched n
        where n.itself and exists (select from recorded r where r.shabad_id = n.shabad_id)
      ),
      m.place
    )
    order by
      m.shabad_id,
      coalesce(m.typed, m.heard) desc,
      -- Of two that sound as near, the one a recording is titled by: it needs no heading.
      (m.typed is null and exists (select from recorded r where r.main_verse_id = m.verse_id)) desc,
      m.verse_id,
      m.heard desc nulls last
  ),
  found as (
    select
      r.id,
      r.play_count,
      -- Its own title or ragi explains it better than a line that only sounds like it.
      case when b.typed is not null or not r.named then b.verse_id end as verse_id,
      b.alike,
      b.itself,
      b.sound,
      case when r.named then greatest(b.typed, 2) else coalesce(b.typed, b.heard) end as nearness
    from
      recorded r
      left join best b on b.shabad_id = r.shabad_id
    where r.named or b.shabad_id is not null
  ),
  page as (
    select f.*
    from found f
    where f.nearness > 1
      -- Sharing the consonants is not enough. `putar` and putr are 0.375 alike, and few
      -- spellings of one word are less. And beside a line that has the word itself, however
      -- it was found, another must come near it: prabh does for `prabhu` (0.57), but after
      -- the lines with `praan` in them it would be 600 that are not meant (0.43).
      or f.nearness >= (select greatest(0.35, 0.55 * max(alike)) from found)
    order by f.nearness desc, f.play_count desc, f.id
    -- Clamped rather than trusted, as `random_shabads` does: this is called from
    -- the browser.
    limit least(greatest(page_size, 1), 100)
    offset greatest(page_from, 0)
  )
  select
    s,
    l.verse_id,
    l.gurmukhi,
    l.gurmukhi_keys,
    l.roman,
    p.nearness,
    h.first_word,
    h.last_word
  from
    page p
    join public.shabads s on s.id = p.id
    left join public.shabad_lines l on l.verse_id = p.verse_id
    left join wanted w on w.sound = p.sound
    left join lateral (
      -- The term itself, counted by the spaces before its first letter and its last.
      select
        regexp_count(left(l.sound, regexp_instr(l.sound, w.itself)), ' ') as first_word,
        regexp_count(left(l.sound, regexp_instr(l.sound, w.itself, 1, 1, 1) - 1), ' ') as last_word
      where p.nearness <= 1 and p.itself
      union all
      select a.place - 1, b.place - 1
      from
        (
          select
            string_to_array(l.sound, ' ') as words,
            string_to_array(regexp_replace(l.sound, 'n(?![aiu])|[aiu]+', '', 'g'), ' ') as consonants,
            string_to_array(regexp_replace(w.sound, 'n(?![aiu])|[aiu]+', '', 'g'), ' ') as typed
          where p.nearness <= 1 and not p.itself
        ) line
        -- The run of words that is that near: the first to end, without any it can lose.
        cross join lateral (
          select min(n) as place
          from generate_series(1, cardinality(line.words)) as n
          where
            extensions.strict_word_similarity(w.sound, array_to_string(line.words[:n], ' ')) >= p.nearness
        ) ends
        cross join lateral (
          select max(n) as place
          from generate_series(1, ends.place) as n
          where
            extensions.strict_word_similarity(w.sound, array_to_string(line.words[n:ends.place], ' '))
              >= p.nearness
        ) starts
        -- It can lack a word at either end: one said twice is heard once, and a(n)mirat is
        -- too far from `Amrit` to bring a run nearer. So it reaches for the words typed
        -- first and last, by their consonants, over no more words than were typed.
        cross join lateral (
          select coalesce(min(n), starts.place) as place
          from generate_series(greatest(1, ends.place - cardinality(line.typed) + 1), starts.place) as n
          where line.consonants[n] = line.typed[1]
        ) a
        cross join lateral (
          select coalesce(max(n), ends.place) as place
          from
            generate_series(
              ends.place, least(cardinality(line.words), a.place + cardinality(line.typed) - 1)
            ) as n
          where line.consonants[n] = line.typed[cardinality(line.typed)]
        ) b
    ) h on true
  order by p.nearness desc, p.play_count desc, p.id;
$$ language sql;

revoke all on function search_shabads(text, text, text, int, int) from public, anon, authenticated;
grant execute on function search_shabads(text, text, text, int, int) to anon, authenticated;
