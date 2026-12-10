// Migrations are applied in production, so a file under supabase/migrations is
// frozen once it reaches main: an edit changes the repo and never the deployed
// schema, and the two drift apart without anyone noticing. Four commits after
// the baseline reached production (2026-08-30) edited one anyway.
//
// Against the merge base with the target branch, this fails on any migration
// that was modified, deleted or renamed, and on a new one that would sort
// before the last migration already on that branch (`supabase db push` refuses
// an out-of-order file, so production would stall on it).
//
//   node scripts/check-migrations.mjs [base]      base defaults to origin/main
//
// The working tree is compared, not HEAD, so an uncommitted edit fails too.
import { execFileSync } from 'node:child_process';

const DIR = 'supabase/migrations';
const NAME = /^\d{14}_[a-z0-9_]+\.sql$/;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const resolves = (ref) => {
  try {
    git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

let base = process.argv[2] || 'origin/main';
if (!resolves(base)) {
  // A push to main after a force push names, as `before`, a commit nothing in
  // the clone reaches any more. The PR that brought the change was checked; the
  // commit itself still can be. Only for a bare sha, so a mistyped ref fails.
  if (/^[0-9a-f]{40}$/.test(base) && resolves('HEAD~1')) {
    console.warn(`check-migrations: ${base} is not in this clone; checking against HEAD~1.`);
    base = 'HEAD~1';
  } else {
    console.error(
      `check-migrations: cannot resolve ${base} (in CI the checkout needs fetch-depth: 0).`
    );
    process.exit(1);
  }
}
const mergeBase = git('merge-base', base, 'HEAD');

const problems = [];
const added = [];
for (const line of git('diff', '--name-status', '-M', mergeBase, '--', DIR).split('\n')) {
  if (!line) continue;
  const [status, ...paths] = line.split('\t');
  if (status === 'A') added.push(paths[0]);
  else if (status.startsWith('R')) problems.push(`renamed: ${paths[0]} -> ${paths[1]}`);
  else if (status === 'D') problems.push(`deleted: ${paths[0]}`);
  else problems.push(`modified: ${paths[0]}`);
}
// A new file that git has not been told about yet is still a new migration.
for (const path of git('ls-files', '--others', '--exclude-standard', '--', DIR).split('\n')) {
  if (path) added.push(path);
}

const onBase = git('ls-tree', '--name-only', mergeBase, `${DIR}/`)
  .split('\n')
  .map((path) => path.slice(DIR.length + 1))
  .filter((name) => name.endsWith('.sql'))
  .sort();
const last = onBase.at(-1) ?? '';
for (const path of added) {
  const name = path.slice(DIR.length + 1);
  if (!NAME.test(name)) problems.push(`badly named: ${path} (want YYYYMMDDHHMMSS_words.sql)`);
  else if (name <= last)
    problems.push(`out of order: ${path} sorts before ${last}, already on ${base}`);
}

if (problems.length) {
  console.error(`Migrations already on ${base} are applied in production and must not change.`);
  console.error('Put the change in a new timestamped file instead (AGENTS.md, "Supabase").\n');
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(`check-migrations: ${onBase.length} unchanged, ${added.length} new, against ${base}.`);
