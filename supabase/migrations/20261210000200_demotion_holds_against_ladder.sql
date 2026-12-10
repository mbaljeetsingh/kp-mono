-- An admin's demotion holds against the trust ladder.
--
-- maybe_promote promoted anyone at or past the threshold whose trust was
-- 'contributor', and could not tell a newcomer from someone an admin had
-- demoted: the next publish of a demoted contributor's work made them trusted
-- again, so an admin could not take publishing rights from anyone with 20+
-- published (standing.db.test.ts). set_trust now marks a demotion, and the
-- ladder leaves a marked account alone. Only promoting them by hand, to trusted
-- or above, clears the mark: unblocking back to contributor is no verdict on
-- their work, and lifting the mark there would let the next publish hand back
-- what the block took away.

alter table profiles add column demoted_at timestamptz;

-- Demotions made before this migration, marked as set_trust would have marked
-- them. Every blocked account was lowered, and unblocking keeps the mark, so a
-- legacy block must not come back to a ladder that re-promotes it. With the
-- ladder running, a contributor at 20+ published got there only by an admin
-- lowering them. The users page shows each one; promoting by hand lifts it.
update profiles p
set demoted_at = now()
where p.trust = 'blocked'
  or (
    p.trust = 'contributor'
    and (
      select count(*) from renditions r
      where r.created_by = p.id and r.status = 'published'
    ) >= 20
  );

comment on column profiles.demoted_at is
  'When an admin last lowered this account''s trust; null once promoted by hand to trusted or above. maybe_promote skips a marked account.';

-- No grant change: the table-level SELECT shows a person their own mark
-- through the existing policy, and UPDATE stays column-level on display_name,
-- so the mark moves only through set_trust(), as trust does.

-- Same checks as before. The enum is ordered blocked < contributor < trusted <
-- reviewer < admin, and in an UPDATE `trust` on the right is the old value.
-- A move to the same level, or blocked to contributor, keeps the mark as is.
create or replace function set_trust(target uuid, level trust_level)
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.authorize('users.manage') then
    raise exception 'not permitted to change trust levels';
  end if;

  -- An admin demoting themselves could leave the archive with no admin at
  -- all, and self-promotion is the escalation this guard exists to prevent.
  if target = (select auth.uid()) then
    raise exception 'trust level cannot be changed on your own account';
  end if;

  update public.profiles
  set trust = level,
      demoted_at = case
        when level < trust then now()
        when level > trust and level > 'contributor' then null
        else demoted_at
      end
  where id = target;
end;
$$;

create or replace function maybe_promote() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  approved bigint;
  threshold constant bigint := 20;
begin
  if new.status <> 'published' or new.created_by is null then
    return new;
  end if;

  select count(*) into approved
  from public.renditions
  where created_by = new.created_by and status = 'published';

  if approved >= threshold then
    update public.profiles
    set trust = 'trusted'
    where id = new.created_by and trust = 'contributor' and demoted_at is null;
  end if;

  return new;
end;
$$;

-- The users page shows the mark, so an admin knows why a contributor past 20
-- published is still a contributor. A new OUT column changes the return type,
-- which create or replace cannot do: drop, recreate, and revoke-then-grant as
-- function_execute_grants.sql does. Otherwise as before.
drop function admin_users();

create function admin_users()
returns table (
  id           uuid,
  email        text,
  display_name text,
  trust        trust_level,
  created_at   timestamptz,
  published    bigint,
  demoted_at   timestamptz
)
language sql stable security definer set search_path = '' as $$
  select
    p.id,
    u.email::text,
    p.display_name,
    p.trust,
    p.created_at,
    count(r.id) filter (where r.status = 'published') as published,
    p.demoted_at
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.renditions r on r.created_by = p.id
  where public.authorize('users.manage')
  group by p.id, u.email, p.display_name, p.trust, p.created_at, p.demoted_at
  order by p.created_at;
$$;

revoke execute on function admin_users() from public, anon;
grant execute on function admin_users() to authenticated;
