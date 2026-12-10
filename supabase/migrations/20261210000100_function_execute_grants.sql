-- Revoke-then-grant, for the functions the baseline only granted.
--
-- A new function is executable by PUBLIC, and authz.sql granted these to
-- authenticated without revoking that first, so anon could call every one
-- (supabase/tests/catalog.test.sql). Most refused in their bodies, but
-- contribution_stats(uuid) answered: anyone with the publishable key could read
-- any account's published and pending counts, and created_by on published
-- renditions names the accounts.

revoke execute on function contribution_stats(uuid)                                  from public, anon;
revoke execute on function set_trust(uuid, trust_level)                              from public, anon;
revoke execute on function set_role_permission(trust_level, app_permission, boolean) from public, anon;
revoke execute on function admin_users()                                             from public, anon;
revoke execute on function app_permissions()                                         from public, anon;

grant execute on function contribution_stats(uuid)                                  to authenticated;
grant execute on function set_trust(uuid, trust_level)                              to authenticated;
grant execute on function set_role_permission(trust_level, app_permission, boolean) to authenticated;
grant execute on function admin_users()                                             to authenticated;
grant execute on function app_permissions()                                         to authenticated;

-- authorize() stays callable by anon, now on purpose rather than by default:
-- the renditions read policy applies to anon and calls it, and Postgres checks
-- EXECUTE on a policy's functions for whoever runs the query, so revoking it
-- would fail every signed-out read. It answers false for anon.
revoke execute on function authorize(app_permission) from public;
grant execute on function authorize(app_permission) to anon, authenticated;

-- The grant alone still let any signed-in account read anyone's counts. The
-- only callers (the trust ladder and the permissions page, through
-- fetchStanding) ask about the signed-in user, so the answer is now theirs
-- alone, or anyone's for users.manage, which admin_users() already shows.
-- Someone else's counts come back as no row, as admin_users() answers a
-- caller without the permission; fetchStanding reads a missing row as zero.
create or replace function contribution_stats(person uuid)
returns table (published bigint, pending bigint)
language sql stable security definer set search_path = '' as $$
  select
    count(*) filter (where status = 'published'),
    count(*) filter (where status <> 'published')
  from public.renditions
  where created_by = person
  having person = (select auth.uid()) or public.authorize('users.manage');
$$;
