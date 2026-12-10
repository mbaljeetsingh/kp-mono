-- Four columns on renditions belong to the pipeline, not to people.
--
--   line_timings   written by align (service key); requeue_alignment_on_recut
--                  clears it on a re-cut or re-tag
--   play_count     moved only by register_play()
--   source         'scan' only from the scanner (service key)
--   scan_verdict   the scanner's own record of what it would have done
--
-- No app sends any of them: the workbench writes its form's fields, publishing
-- writes status. But authz.sql grants insert and update on the whole table to
-- authenticated, and the policies check only created_by and status, so any
-- signed-up account could save a draft carrying all four
-- (pipeline-columns.db.test.ts). Once a reviewer published it, forged timings
-- stayed (align takes only rows with none), a play count of a million ranked
-- first under popular, and deleting a forged scan draft wrote a scan_rejections
-- row that stopped the scanner ever suggesting that shabad on that recording.
--
-- A trigger rather than column grants: revoking the columns would make the
-- table's insert and update grants column lists that every future column has
-- to join, and forgetting one fails as a permission error in the workbench.
-- This resets instead of refusing, so a stale client that sends a row back
-- whole still saves; the values it sent were never its to change.
--
-- Keyed on current_user, not the JWT's role: register_play() is a definer
-- function and runs as its owner, so its play_count update passes, while the
-- claim inside it still says anon. The function is invoker for the same
-- reason. Named to fire before renditions_recut_requeues_alignment (row
-- triggers run in name order): that one clears line_timings on a re-cut, and
-- must have the last word.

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
  else
    new.line_timings := old.line_timings;
    new.play_count := old.play_count;
    new.source := old.source;
    new.scan_verdict := old.scan_verdict;
  end if;
  return new;
end;
$$;

revoke all on function private.keep_pipeline_columns() from public, anon, authenticated;

create trigger renditions_keep_pipeline_columns
  before insert or update on public.renditions
  for each row execute function private.keep_pipeline_columns();

comment on function private.keep_pipeline_columns() is
  'Resets line_timings, play_count, source and scan_verdict on a rendition '
  'written by anon or authenticated: those columns are the pipeline''s.';
