import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'vite-plus';

// Repo-wide lint, format and task-cache rules. Each app keeps its own build and
// test config (apps/*/vite.config.ts, packages/api/vitest.config.ts).

// Build output, native projects and tool state. `packages/aligner` is Python.
const NOT_OURS = [
  '**/dist/**',
  '**/build/**',
  '**/.expo/**',
  // wrangler dev's bundle of the BaniDB proxy Worker.
  '**/.wrangler/**',
  // Agent worktrees: checkouts of this repo, linted on their own branch.
  '.claude/**',
  'apps/mobile/ios/**',
  'apps/mobile/android/**',
  'packages/aligner/**',
  'supabase/**',
];

// eslint-plugin-react-hooks, run by Oxlint as a JS plugin. Oxlint reserves the
// `react-hooks` name for its own native port, which has only rules-of-hooks
// and exhaustive-deps — not the React Compiler rules (refs, set-state-in-effect,
// immutability, purity…) that found this codebase's real bugs. So the plugin
// loads under an alias, its recommended set renamed to match, and a
// suppression names it as `react-hooks-js/<rule>`.
const reactHooksRules = Object.fromEntries(
  Object.entries(reactHooks.configs.recommended.rules).map(([rule, level]) => [
    rule.replace(/^react-hooks\//, 'react-hooks-js/'),
    level,
  ])
);

export default defineConfig({
  // Narrow on purpose.
  //
  // Oxfmt owns formatting and tsc owns types, so a lint config that repeats
  // either is noise someone will eventually switch off. What neither of them
  // can see is the rules of hooks — and that is precisely where this
  // codebase's bugs live: a store pushing status at 10Hz through selector
  // subscriptions, refs mirrored into effects so a listener attached once does
  // not go stale, and one deliberate dependency omission in the admin
  // workbench that restarts a 70-minute file if it is ever "corrected".
  //
  // So: react-hooks, Oxlint's default correctness rules (the equivalent of the
  // ESLint and typescript-eslint recommended sets this replaced), and the
  // handful of type-aware rules that catch a real defect rather than a
  // preference. A floating promise is how audio silently fails to start.
  lint: {
    plugins: ['typescript'],
    jsPlugins: [
      { name: 'react-hooks-js', specifier: 'eslint-plugin-react-hooks' },
      './scripts/lint/kp.mjs',
    ],
    ignorePatterns: NOT_OURS,
    // Rules that read TypeScript's types. Type errors themselves stay with
    // each package's `tsc --noEmit`.
    options: { typeAware: true },
    rules: {
      // Errors, like the rest (exhaustive-deps stays the plugin's warning).
      // The React Compiler advisories found eight real ones: forms reloaded by
      // an effect a render after the thing they were reloading for, so a
      // dialog showed the last playlist's name and the tagging workbench
      // showed the previous row's. All eight are fixed by deriving the value
      // or remounting on a `key`. The sites that remain carry a suppression
      // naming the reason at the line, which is the honest way to keep an
      // exception — unlike a global downgrade, it cannot quietly cover the
      // next one.
      ...reactHooksRules,

      // A query's error is a plain object: throw toError(error) from @kp/api.
      // See scripts/lint/kp.mjs.
      'kp/throw-to-error': 'error',

      // An un-awaited, uncaught promise loses its error — the audio that never
      // starts and says nothing. `void` marks one that is deliberately let go.
      'typescript/no-floating-promises': 'error',

      // tsc's noUnusedLocals already reports these, and it does so with the
      // apps' real configs rather than this one. Two voices, one complaint.
      'no-unused-vars': 'off',

      // An `any` in a .d.ts shim is not worth a rewrite, but it is worth seeing.
      'typescript/no-explicit-any': 'warn',

      // Hooks hand back closures (`const { save } = useRecentSearches()`),
      // never `this`-bound methods, so passing one on is always safe.
      'typescript/unbound-method': 'off',

      // Spreading a string into code points is the point here: a Gurmukhi
      // letter and its vowel sign are counted apart (core/line-match.ts,
      // title-script.ts), and the mp3 tags are ASCII.
      'typescript/no-misused-spread': 'off',
    },
  },
  // Prettier's settings, unchanged: Oxfmt is Prettier-compatible, so the code
  // it formats is the code Prettier formatted.
  fmt: {
    printWidth: 100,
    trailingComma: 'es5',
    tabWidth: 2,
    semi: true,
    singleQuote: true,
    useTabs: false,
    arrowParens: 'always',
    // Key order in package.json is the author's.
    sortPackageJson: false,
    // What .prettierignore held. Oxfmt, like Prettier, also skips gitignored
    // files.
    ignorePatterns: [
      'packages/crawler/out/**',
      'pnpm-lock.yaml',
      // Written by the Supabase CLI while the local stack runs. Untracked, and
      // not ours to format.
      'supabase/.temp/**',
      // Generated by the shadcn CLI — left in upstream formatting so a re-add
      // produces a clean diff rather than a whole-file reformat.
      'packages/ui/src/components/ui/**',
      // The Python aligner's virtualenv and transcript cache: its own
      // .gitignore keeps them out of git, but not out of a root-level formatter.
      'packages/aligner/.venv/**',
      'packages/aligner/cache/**',
      // Agent worktrees: checkouts of this repo, formatted on their own branch.
      '.claude/worktrees/**',
      // Prettier never formatted TOML; Oxfmt would. The netlify.toml files and
      // supabase/config.toml stay as written.
      '**/*.toml',
    ],
  },
  // Cache package scripts run through `vp run` (typecheck, test, build): a
  // package whose inputs haven't changed replays its last result.
  //
  // The cache key must include which database a bundle talks to, or a changed
  // Supabase URL replays a bundle pointing at the old one (turbo.json hashed
  // VITE_SUPABASE_URL/KEY and each app's .env for exactly this). Nothing to
  // configure here, and checked by hand when this moved: `vp build` reports
  // the VITE_* variables it reads, so changing one is a cache miss, and the
  // runner records every file a task opens, gitignored .env included. Tasks
  // run in a clean environment, so the apps' build scripts call `vp build`,
  // the cache-reporting one, and a VITE_SUPABASE_URL set in the shell (as
  // Netlify sets it) still lands in the bundle. (turbo also hashed NETLIFY;
  // nothing reads it, and it is not passed through.)
  // Not covered: a Node bump (.nvmrc) alone does not invalidate the cache.
  run: { cache: { scripts: true } },
});
