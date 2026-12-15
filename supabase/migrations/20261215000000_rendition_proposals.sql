-- Proposals: contributors fix the scanner's drafts and suggest changes to
-- published shabads, a reviewer decides, and a fix that lands earns a step on
-- the trust ladder.
--
-- Most tagging is now checking the scan: its drafts carry the shabad and the
-- line, and what a person adds is the edges. Until now only reviewers could
-- see or touch a draft nobody asked for, and the ladder counted only rows a
-- contributor created, so the work that actually needs doing earned nothing,
-- and an old published tag with a bad edge had no way back except a reviewer
-- noticing it.
--
-- A proposal is a row of its own, never an edit to the rendition. The
-- renditions policies stay as they are: a contributor who could UPDATE a
-- nightly draft could also set created_by to themselves and collect the
-- scanner's work as their own. The live row stays what listeners hear until
-- a reviewer applies the proposal, through decide_proposal, in one place.
--
-- Kinds, by the row's state when proposed:
--   scan_fix    new edges, or a different shabad or line, for a scan draft
--   scan_ok     the scan draft is right as it is
--   scan_wrong  there is no shabad there: approving deletes the draft, which
--               records a rejection the scanner learns from, as a delete does
--   change      anything editable on a published rendition
--
-- Credit (the trust ladder): a scan_fix or change that a reviewer approves,
-- when it moved an edge 3 s or more or changed the shabad, on a rendition the
-- proposer did not create, once per person per rendition. Under 3 s is inside
-- the edge convention's own 1-2 s lead-in, so a reviewer could not call it
-- wrong, and nudging would be a way to climb. Decided once, at approval, from
-- what the proposer sent — a reviewer's later edit neither earns nor removes
-- it. scan_ok and scan_wrong never earn: agreeing with the machine is not the
-- judgment the ladder promotes for.

create type proposal_kind as enum ('scan_fix', 'scan_ok', 'scan_wrong', 'change');
create type proposal_state as enum ('open', 'applied', 'rejected', 'stale', 'withdrawn');

create table rendition_proposals (
  id                  uuid primary key default gen_random_uuid(),
  rendition_id        uuid not null
                        constraint rendition_proposals_rendition_id_fkey
                        references renditions on delete cascade,
  proposed_by         uuid not null
                        constraint rendition_proposals_proposed_by_fkey
                        references profiles on delete cascade,
  kind                proposal_kind not null,
  state               proposal_state not null default 'open',

  -- The live row as the proposer saw it. Approving compares these with the
  -- row as it is then: a row changed in between gets the proposal marked
  -- stale instead of overwritten. Not updated_at, which plays and the aligner
  -- bump on rows nobody edited.
  base_start          numeric(10,2) not null,
  base_end            numeric(10,2) not null,
  base_shabad_id      int,
  base_main_verse_id  int,
  base_status         rendition_status not null,
  base_name           text not null,
  base_name_gurmukhi  text,
  base_raag           text,
  base_taal           text,

  -- What it should become. Null for scan_ok and scan_wrong, which change nothing.
  start_sec           numeric(10,2),
  end_sec             numeric(10,2),
  shabad_id           int,
  main_verse_id       int,
  name                text,
  name_gurmukhi       text,
  raag                text,
  taal                text,

  -- Whether the proposer played near every edge they moved. Asked, never
  -- enforced: the page can be lied to, and the reviewer's listening is the
  -- check. Shown to the reviewer as "edge not played".
  heard               boolean not null default true,
  credited            boolean not null default false,
  decided_by          uuid
                        constraint rendition_proposals_decided_by_fkey
                        references profiles on delete set null,
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),

  constraint rendition_proposals_values check (
    kind in ('scan_ok', 'scan_wrong')
    or (start_sec is not null and end_sec > start_sec and start_sec >= 0
        and shabad_id is not null and main_verse_id is not null and name is not null)
  )
);

-- One fix at a time on a scan draft: whoever sent it first holds it until a
-- reviewer decides, so two contributors never fix the same draft twice.
-- "Looks right" and "not a shabad" hold nothing: they change nothing, and a
-- hold on them would let one account empty everyone's shelf with a click a
-- draft. Several can wait side by side; the first decided makes the rest
-- stale (publishing changes the status) or takes them with it (the delete).
create unique index rendition_proposals_one_per_scan_draft
  on rendition_proposals (rendition_id)
  where state = 'open' and kind = 'scan_fix';
-- And one open suggestion per person per rendition: a second replaces the first.
create unique index rendition_proposals_one_each
  on rendition_proposals (rendition_id, proposed_by)
  where state = 'open';
create index rendition_proposals_open_idx
  on rendition_proposals (created_at, id)
  where state = 'open';
create index rendition_proposals_credited_idx
  on rendition_proposals (proposed_by)
  where credited;

alter table rendition_proposals enable row level security;

-- Every write goes through the functions below; the table is read-only to
-- the API. A proposer sees their own, a reviewer sees all of them.
revoke all on rendition_proposals from anon, authenticated;
create policy "own proposals, or any with review"
  on rendition_proposals for select to authenticated
  using (proposed_by = (select auth.uid()) or authorize('renditions.review'));
grant select on rendition_proposals to authenticated;
grant all on rendition_proposals to service_role;

comment on table rendition_proposals is
  'A contributor''s fix to a scan draft, or suggested change to a published '
  'rendition, waiting for a reviewer. Written only through propose_rendition, '
  'decide_proposal and withdraw_proposal.';

-- Scan drafts are what contributors now fix, so they can read them. A new
-- policy beside the existing one (policies are or-ed), not an edit to it.
create policy "scan drafts are readable to anyone who tags"
  on renditions for select to authenticated
  -- Nightly drafts only (nobody's): a scan someone asked for is theirs to
  -- finish, takes no suggestions, and stays as private as their own drafts.
  using (source = 'scan' and status <> 'published' and created_by is null
         and authorize('renditions.propose'));

-- ── The rule ─────────────────────────────────────────────────────────────
-- 3 s, as FIX_EDGE_SECONDS in @kp/core. proposals.db.test.ts sends 2.99 and
-- 3.00 through approval, so the two cannot drift apart unnoticed.

create function private.is_real_fix(
  b_start numeric, b_end numeric, b_shabad int,
  n_start numeric, n_end numeric, n_shabad int
) returns boolean
language sql immutable set search_path = '' as $$
  select abs(n_start - b_start) >= 3
      or abs(n_end - b_end) >= 3
      or n_shabad is distinct from b_shabad;
$$;

revoke all on function private.is_real_fix(numeric, numeric, int, numeric, numeric, int)
  from public, anon, authenticated;

-- ── The ladder: one count for the trigger and approvals ─────────────────
-- contribution_stats and admin_users count the same two parts apart, to show
-- them; a change to what counts belongs in all three.

create function private.ladder_count(person uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select
    (select count(*) from public.renditions
     where created_by = person and status = 'published')
    + (select count(*) from public.rendition_proposals p
       join public.renditions r on r.id = p.rendition_id
       where p.proposed_by = person and p.credited and r.status = 'published');
$$;

create function private.promote_if_due(person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  threshold constant bigint := 20;
begin
  if person is null then
    return;
  end if;
  if private.ladder_count(person) >= threshold then
    update public.profiles
    set trust = 'trusted'
    where id = person and trust = 'contributor' and demoted_at is null;
  end if;
end;
$$;

revoke all on function private.ladder_count(uuid) from public, anon, authenticated;
revoke all on function private.promote_if_due(uuid) from public, anon, authenticated;

-- Same trigger, same threshold, now counting fixes too.
create or replace function maybe_promote() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'published' or new.created_by is null then
    return new;
  end if;
  perform private.promote_if_due(new.created_by);
  return new;
end;
$$;

-- The card's numbers. A new OUT column changes the return type: drop,
-- recreate, revoke-then-grant as function_execute_grants.sql does. pending now
-- counts open proposals as well: both are "in review".
drop function contribution_stats(uuid);

create function contribution_stats(person uuid)
returns table (published bigint, pending bigint, fixes bigint)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*) from public.renditions
     where created_by = person and status = 'published'),
    (select count(*) from public.renditions
     where created_by = person and status <> 'published')
      + (select count(*) from public.rendition_proposals
         where proposed_by = person and state = 'open'),
    (select count(*) from public.rendition_proposals p
     join public.renditions r on r.id = p.rendition_id
     where p.proposed_by = person and p.credited and r.status = 'published')
  where person = (select auth.uid()) or public.authorize('users.manage');
$$;

revoke execute on function contribution_stats(uuid) from public, anon;
grant execute on function contribution_stats(uuid) to authenticated;

-- ── A rendition changing under an open proposal makes it stale ───────────
-- So Review never lists a fix to a row that has moved on: a reviewer who
-- re-cuts or publishes the draft directly, or another proposal applied.

create function private.stale_open_proposals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.rendition_proposals p
  set state = 'stale', decided_at = now()
  where p.rendition_id = new.id
    and p.state = 'open'
    and (p.base_start is distinct from new.start_sec
         or p.base_end is distinct from new.end_sec
         or p.base_shabad_id is distinct from new.shabad_id
         or p.base_main_verse_id is distinct from new.main_verse_id
         or p.base_status is distinct from new.status);
  return null;
end;
$$;

revoke all on function private.stale_open_proposals() from public, anon, authenticated;

create trigger renditions_stale_open_proposals
  after update of start_sec, end_sec, shabad_id, main_verse_id, status on renditions
  for each row execute function private.stale_open_proposals();

-- ── Applying ─────────────────────────────────────────────────────────────
-- Shared by a reviewer's approval and a trusted account fixing an ownerless
-- nightly draft. Runs as the owner, past the renditions policies, so it is
-- private and both callers check who is asking first. The row's own triggers
-- still run: a re-cut clears line_timings for align, a new shabad without its
-- Gurmukhi title clears that, publishing needs the line.

create function private.apply_proposal(proposal uuid, decider uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.rendition_proposals;
  live public.renditions;
  earns boolean;
begin
  -- The rendition before the proposal, as propose_rendition and a direct edit
  -- (through the stale trigger) take them: one order, so an approval racing
  -- a re-send or a reviewer's edit waits instead of deadlocking.
  select * into live from public.renditions
  where id = (select rendition_id from public.rendition_proposals where id = proposal)
  for update;
  select * into p from public.rendition_proposals where id = proposal for update;

  -- The titles, raag and taal count only where the proposal changes them:
  -- another approved suggestion or fill_names may have set one since, and
  -- that is a conflict only if this one would overwrite it.
  if live.start_sec is distinct from p.base_start
     or live.end_sec is distinct from p.base_end
     or live.shabad_id is distinct from p.base_shabad_id
     or live.main_verse_id is distinct from p.base_main_verse_id
     or live.status is distinct from p.base_status
     or (p.kind in ('scan_fix', 'change') and (
          (p.name is distinct from p.base_name and live.name is distinct from p.base_name)
          or (p.name_gurmukhi is distinct from p.base_name_gurmukhi
              and live.name_gurmukhi is distinct from p.base_name_gurmukhi)
          or (p.raag is distinct from p.base_raag and live.raag is distinct from p.base_raag)
          or (p.taal is distinct from p.base_taal and live.taal is distinct from p.base_taal)))
  then
    update public.rendition_proposals
    set state = 'stale', decided_by = decider, decided_at = now()
    where id = proposal;
    return 'stale';
  end if;

  if p.kind = 'scan_wrong' then
    -- record_scan_rejection reads auth.uid(), the reviewer, as a delete from
    -- the app does. The cascade takes the proposal with it.
    delete from public.renditions where id = live.id;
    return 'deleted';
  elsif p.kind = 'scan_ok' then
    update public.renditions set status = 'published' where id = live.id;
  else
    update public.renditions
    set start_sec = p.start_sec,
        end_sec = p.end_sec,
        shabad_id = p.shabad_id,
        main_verse_id = p.main_verse_id,
        -- Only what the proposer changed: the rest keeps what the row has now.
        name = case when p.name is distinct from p.base_name then p.name else live.name end,
        name_gurmukhi = case when p.name_gurmukhi is distinct from p.base_name_gurmukhi
                             then p.name_gurmukhi else live.name_gurmukhi end,
        raag = case when p.raag is distinct from p.base_raag then p.raag else live.raag end,
        taal = case when p.taal is distinct from p.base_taal then p.taal else live.taal end,
        status = 'published'
    where id = live.id;
  end if;

  earns := p.kind in ('scan_fix', 'change')
    and decider is distinct from p.proposed_by
    and live.created_by is distinct from p.proposed_by
    and private.is_real_fix(p.base_start, p.base_end, p.base_shabad_id,
                            p.start_sec, p.end_sec, p.shabad_id)
    and not exists (
      select 1 from public.rendition_proposals q
      where q.rendition_id = p.rendition_id
        and q.proposed_by = p.proposed_by
        and q.credited
    );

  -- After the rendition's update, whose trigger marked every open proposal
  -- on it stale, this one included: this one is the one that was applied.
  update public.rendition_proposals
  set state = 'applied', credited = earns, decided_by = decider, decided_at = now()
  where id = proposal;

  perform private.promote_if_due(p.proposed_by);
  return 'applied';
end;
$$;

revoke all on function private.apply_proposal(uuid, uuid) from public, anon, authenticated;

-- ── What the app calls ───────────────────────────────────────────────────

create function propose_rendition(
  target uuid,
  what proposal_kind,
  seen_start numeric,
  seen_end numeric,
  seen_shabad_id int,
  seen_main_verse_id int,
  seen_status rendition_status,
  new_start numeric default null,
  new_end numeric default null,
  new_shabad_id int default null,
  new_main_verse_id int default null,
  new_name text default null,
  new_name_gurmukhi text default null,
  new_raag text default null,
  new_taal text default null,
  heard_edges boolean default true
) returns public.rendition_proposals
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  live public.renditions;
  made public.rendition_proposals;
  n_raag text := nullif(trim(new_raag), '');
  n_taal text := nullif(trim(new_taal), '');
begin
  if me is null or not public.authorize('renditions.propose') then
    raise exception 'Your account cannot suggest changes.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into live from public.renditions where id = target for update;
  if not found then
    raise exception 'That shabad is gone. It may have been deleted.'
      using errcode = 'check_violation';
  end if;

  if live.status = 'published' then
    if what <> 'change' then
      raise exception 'A published shabad takes a suggested change.'
        using errcode = 'check_violation';
    end if;
  elsif live.source = 'scan' then
    if what = 'change' then
      raise exception 'A scan suggestion is fixed, confirmed or marked wrong.'
        using errcode = 'check_violation';
    end if;
    -- A scan somebody asked for drafts into their hands (created_by): theirs
    -- to finish, as their own tagging is. Suggestions are for the nightly
    -- drafts nobody owns, which otherwise wait on a reviewer alone.
    if live.created_by is not null then
      raise exception 'Someone asked for this scan and is checking it.'
        using errcode = 'check_violation';
    end if;
  else
    raise exception 'Only scan suggestions and published shabads take suggestions.'
      using errcode = 'check_violation';
  end if;

  -- Whoever may edit it directly does: a proposal from a reviewer would only
  -- wait for themselves, and an author's own draft is theirs to change.
  if public.authorize('renditions.review')
     or (live.created_by = me and live.status <> 'published') then
    raise exception 'You can edit this one directly.'
      using errcode = 'check_violation';
  end if;

  if live.start_sec is distinct from round(seen_start, 2)
     or live.end_sec is distinct from round(seen_end, 2)
     or live.shabad_id is distinct from seen_shabad_id
     or live.main_verse_id is distinct from seen_main_verse_id
     or live.status is distinct from seen_status then
    raise exception 'This shabad changed since you opened it. Reload to see the change.'
      using errcode = 'check_violation';
  end if;

  if what = 'scan_fix' and exists (
    select 1 from public.rendition_proposals p
    where p.rendition_id = target and p.state = 'open'
      and p.kind = 'scan_fix' and p.proposed_by <> me
  ) then
    raise exception 'Someone else has already sent this one for review.'
      using errcode = 'check_violation';
  end if;

  if what in ('scan_fix', 'change') then
    if new_start is null or new_end is null or nullif(trim(new_name), '') is null then
      raise exception 'A suggestion needs both edges and a name.'
        using errcode = 'check_violation';
    end if;
    if new_start < 0 or round(new_end, 2) <= round(new_start, 2) then
      raise exception 'The end must come after the start.'
        using errcode = 'check_violation';
    end if;
    if new_shabad_id is null or new_main_verse_id is null then
      raise exception 'Pick the shabad and its line before sending it.'
        using errcode = 'check_violation';
    end if;
    if round(new_start, 2) = live.start_sec
       and round(new_end, 2) = live.end_sec
       and new_shabad_id is not distinct from live.shabad_id
       and new_main_verse_id is not distinct from live.main_verse_id
       and trim(new_name) is not distinct from live.name
       and nullif(trim(new_name_gurmukhi), '') is not distinct from live.name_gurmukhi
       and n_raag is not distinct from live.raag
       and n_taal is not distinct from live.taal then
      raise exception '%', case when what = 'scan_fix'
          then 'Nothing changed. If the suggestion is right as it is, say Looks right.'
          else 'Nothing changed.' end
        using errcode = 'check_violation';
    end if;
  end if;

  -- Twenty waiting at once is plenty to be getting on with, and the limit
  -- keeps one account from holding every nightly draft with a nudge each.
  -- Reviewers never get here; their own edits are direct.
  if (select count(*) from public.rendition_proposals p
      where p.proposed_by = me and p.state = 'open' and p.rendition_id <> target) >= 20 then
    raise exception 'You have 20 suggestions waiting for review. Once some are decided you can send more.'
      using errcode = 'check_violation';
  end if;

  -- A second suggestion from the same person replaces their first.
  update public.rendition_proposals
  set state = 'withdrawn', decided_at = now()
  where rendition_id = target and proposed_by = me and state = 'open';

  insert into public.rendition_proposals (
    rendition_id, proposed_by, kind,
    base_start, base_end, base_shabad_id, base_main_verse_id, base_status,
    base_name, base_name_gurmukhi, base_raag, base_taal,
    start_sec, end_sec, shabad_id, main_verse_id, name, name_gurmukhi, raag, taal,
    heard
  ) values (
    target, me, what,
    live.start_sec, live.end_sec, live.shabad_id, live.main_verse_id, live.status,
    live.name, live.name_gurmukhi, live.raag, live.taal,
    case when what in ('scan_fix', 'change') then round(new_start, 2) end,
    case when what in ('scan_fix', 'change') then round(new_end, 2) end,
    case when what in ('scan_fix', 'change') then new_shabad_id end,
    case when what in ('scan_fix', 'change') then new_main_verse_id end,
    case when what in ('scan_fix', 'change') then trim(new_name) end,
    case when what in ('scan_fix', 'change') then nullif(trim(new_name_gurmukhi), '') end,
    case when what in ('scan_fix', 'change') then n_raag end,
    case when what in ('scan_fix', 'change') then n_taal end,
    coalesce(heard_edges, true)
  )
  returning * into made;

  -- Trusted publishes its own work without review, and a fixed nightly draft
  -- (nobody's) is as much its own work as a hand tag: published now. Only a
  -- real fix: "looks right" on a machine draft, or a nudge or a raag on one,
  -- still goes past a reviewer, since publishing the scanner's output
  -- essentially unchanged is the auto-publish this project has chosen not to
  -- switch on. No credit for deciding your own.
  if what = 'scan_fix' and live.created_by is null
     and public.authorize('renditions.publish')
     and private.is_real_fix(live.start_sec, live.end_sec, live.shabad_id,
                             round(new_start, 2), round(new_end, 2), new_shabad_id) then
    perform private.apply_proposal(made.id, me);
    select * into made from public.rendition_proposals where id = made.id;
  end if;

  return made;
end;
$$;

create function decide_proposal(proposal uuid, approve boolean) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.authorize('renditions.review') then
    raise exception 'Only reviewers decide suggestions.'
      using errcode = 'insufficient_privilege';
  end if;
  -- The rendition first, then the proposal: apply_proposal's order.
  perform 1 from public.renditions
  where id = (select rendition_id from public.rendition_proposals where id = proposal)
  for update;
  perform 1 from public.rendition_proposals
  where id = proposal and state = 'open'
  for update;
  if not found then
    raise exception 'That suggestion was already dealt with.'
      using errcode = 'check_violation';
  end if;
  if not approve then
    update public.rendition_proposals
    set state = 'rejected', decided_by = auth.uid(), decided_at = now()
    where id = proposal;
    return 'rejected';
  end if;
  return private.apply_proposal(proposal, auth.uid());
end;
$$;

create function withdraw_proposal(proposal uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.rendition_proposals
  set state = 'withdrawn', decided_at = now()
  where id = proposal and proposed_by = auth.uid() and state = 'open';
  if not found then
    raise exception 'That suggestion was already dealt with.'
      using errcode = 'check_violation';
  end if;
end;
$$;

-- What is waiting on a recording's scan drafts, and whether it is yours: the
-- tag page says "already sent for review" without seeing anyone else's
-- proposal, which the table's policy keeps from it. A fix holds the draft;
-- a "looks right" or "not a shabad" holds nothing but is still said, so a
-- reviewer publishing or accepting all does not discard it unseen. A draft
-- can have several rows here.
create function claimed_scan_drafts(track text)
returns table (rendition_id uuid, mine boolean, kind proposal_kind)
language sql stable security definer set search_path = '' as $$
  select p.rendition_id, p.proposed_by = (select auth.uid()), p.kind
  from public.rendition_proposals p
  join public.renditions r on r.id = p.rendition_id
  where r.track_id = track and p.state = 'open' and p.kind <> 'change'
    and public.authorize('renditions.propose');
$$;

revoke all on function propose_rendition(uuid, proposal_kind, numeric, numeric, int, int,
  rendition_status, numeric, numeric, int, int, text, text, text, text, boolean)
  from public, anon;
revoke all on function decide_proposal(uuid, boolean) from public, anon;
revoke all on function withdraw_proposal(uuid) from public, anon;
revoke all on function claimed_scan_drafts(text) from public, anon;
grant execute on function propose_rendition(uuid, proposal_kind, numeric, numeric, int, int,
  rendition_status, numeric, numeric, int, int, text, text, text, text, boolean)
  to authenticated;
grant execute on function decide_proposal(uuid, boolean) to authenticated;
grant execute on function withdraw_proposal(uuid) to authenticated;
grant execute on function claimed_scan_drafts(text) to authenticated;

-- The same, for any rows: Review's lists span recordings and would otherwise
-- page through every open proposal to find out (a capped list missed some).
create function held_scan_drafts(ids uuid[])
returns table (rendition_id uuid, kind proposal_kind)
language sql stable security definer set search_path = '' as $$
  select p.rendition_id, p.kind
  from public.rendition_proposals p
  where p.rendition_id = any(ids) and p.state = 'open' and p.kind <> 'change'
    and public.authorize('renditions.propose');
$$;

revoke all on function held_scan_drafts(uuid[]) from public, anon;
grant execute on function held_scan_drafts(uuid[]) to authenticated;

-- ── The Suggested shelf, for contributors ────────────────────────────────
-- One column more, last, as create or replace needs: scan drafts nobody has
-- claimed. A contributor's shelf turns on it, or it would fill with
-- recordings whose every draft is already waiting on a reviewer.

create or replace view recordings as
select
  t.id, t.url, t.tree, t.artist_dir, t.date, t.raw_filename, t.title,
  t.slot_start_sec, t.slot_end_sec,
  a.photo_path as artist_photo,
  est.seconds as est_seconds,
  coalesce(rc.renditions, 0) as renditions,
  coalesce(rc.published, 0) as published,
  case
    when est.seconds is not null then greatest(
      round(
        greatest(est.seconds, coalesce(rc.max_end_sec, 0))
          - coalesce(rc.tagged_seconds, 0)
      )::int,
      0
    )
  end as untagged_seconds,
  t.tagged_done_at,
  greatest(rc.last_tagged_at, t.tagged_done_at) as last_activity_at,
  coalesce(rc.scan_drafts, 0) as scan_drafts,
  coalesce(rc.scan_unclaimed, 0) as scan_unclaimed
from tracks t
-- Nominal length straight from the filename slot; null for puratan, which
-- carries no slot. Computed once here so the est_seconds column and the
-- untagged_seconds arithmetic cannot drift apart.
cross join lateral (
  select case
    when t.slot_start_sec is not null and t.slot_end_sec > t.slot_start_sec
      then t.slot_end_sec - t.slot_start_sec
  end as seconds
) est
left join artists a on a.name = t.artist_dir
left join (
  -- Union length per track: each span contributes only what reaches past the
  -- furthest end seen so far, so overlaps count once. Every status counts as
  -- coverage — a draft still occupies its minutes.
  select track_id,
         count(*) as renditions,
         count(*) filter (where status = 'published') as published,
         sum(greatest(end_sec - greatest(start_sec, coalesce(prev_end, 0)), 0))
           as tagged_seconds,
         max(end_sec) as max_end_sec,
         max(created_at) as last_tagged_at,
         count(*) filter (where source = 'scan' and status <> 'published')
           as scan_drafts,
         count(*) filter (where source = 'scan' and status <> 'published'
                            and created_by is null and not claimed)
           as scan_unclaimed
  from (
    select track_id, start_sec, end_sec, status, source, created_at, created_by,
           -- Held by anyone's fix, or already answered by you in any way: a
           -- "looks right" you sent leaves nothing for you to do there.
           exists (
             select 1 from rendition_proposals p
             where p.rendition_id = renditions.id and p.state = 'open'
               and (p.kind = 'scan_fix' or p.proposed_by = (select auth.uid()))
           ) as claimed,
           max(end_sec) over (
             partition by track_id
             order by start_sec, end_sec
             rows between unbounded preceding and 1 preceding
           ) as prev_end
    from renditions
  ) spans
  group by track_id
) rc on rc.track_id = t.id
where t.tree <> 'daywise'
  and t.missing_since is null
  and not (t.flags @> array['unplayable-format']);

-- ── The users page ───────────────────────────────────────────────────────
-- Fixes count toward the ladder, so the page that explains a promotion shows
-- them beside the published count; otherwise a contributor promoted at 15
-- published and 5 fixes reads as promoted by hand. A new OUT column changes
-- the return type: drop, recreate, revoke-then-grant, as
-- 20261210000200_demotion_holds_against_ladder.sql did. Otherwise as before.
drop function admin_users();

create function admin_users()
returns table (
  id           uuid,
  email        text,
  display_name text,
  trust        trust_level,
  created_at   timestamptz,
  published    bigint,
  demoted_at   timestamptz,
  fixes        bigint
)
language sql stable security definer set search_path = '' as $$
  select
    p.id,
    u.email::text,
    p.display_name,
    p.trust,
    p.created_at,
    count(r.id) filter (where r.status = 'published') as published,
    p.demoted_at,
    (select count(*) from public.rendition_proposals c
     join public.renditions cr on cr.id = c.rendition_id
     where c.proposed_by = p.id and c.credited and cr.status = 'published') as fixes
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.renditions r on r.created_by = p.id
  where public.authorize('users.manage')
  group by p.id, u.email, p.display_name, p.trust, p.created_at, p.demoted_at
  order by p.created_at;
$$;

revoke execute on function admin_users() from public, anon;
grant execute on function admin_users() to authenticated;

-- ── Everyone sees what is waiting ─────────────────────────────────────────
-- Every open suggestion, for anyone who tags: so nobody fixes again what is
-- already in review, and the work is seen. Read-only, and without who sent
-- it (names are private): `mine` marks the caller's own. The table's own
-- policy still shows each person only theirs; this answers without it.
-- own_tag and credited_before, which say something about the sender, are for
-- reviewers, who need them to know what an approval earns.
create function open_proposals()
returns table (
  id                  uuid,
  rendition_id        uuid,
  kind                proposal_kind,
  state               proposal_state,
  base_start          numeric,
  base_end            numeric,
  base_shabad_id      int,
  base_main_verse_id  int,
  base_status         rendition_status,
  base_name           text,
  base_name_gurmukhi  text,
  base_raag           text,
  base_taal           text,
  start_sec           numeric,
  end_sec             numeric,
  shabad_id           int,
  main_verse_id       int,
  name                text,
  name_gurmukhi       text,
  raag                text,
  taal                text,
  heard               boolean,
  credited            boolean,
  decided_at          timestamptz,
  created_at          timestamptz,
  mine                boolean,
  own_tag             boolean,
  credited_before     boolean
)
language sql stable security definer set search_path = '' as $$
  select
    p.id, p.rendition_id, p.kind, p.state,
    p.base_start, p.base_end, p.base_shabad_id, p.base_main_verse_id, p.base_status,
    p.base_name, p.base_name_gurmukhi, p.base_raag, p.base_taal,
    p.start_sec, p.end_sec, p.shabad_id, p.main_verse_id,
    p.name, p.name_gurmukhi, p.raag, p.taal,
    p.heard, p.credited, p.decided_at, p.created_at,
    p.proposed_by = (select auth.uid()),
    case when public.authorize('renditions.review')
      then r.created_by is not distinct from p.proposed_by end,
    case when public.authorize('renditions.review')
      then exists (
        select 1 from public.rendition_proposals c
        where c.rendition_id = p.rendition_id and c.proposed_by = p.proposed_by
          and c.credited
      ) end
  from public.rendition_proposals p
  join public.renditions r on r.id = p.rendition_id
  where p.state = 'open' and public.authorize('renditions.propose')
  order by p.created_at, p.id
  limit 100;
$$;

revoke all on function open_proposals() from public, anon;
grant execute on function open_proposals() to authenticated;
