/**
 * The App Store listing (EAS Metadata), with what cannot live in
 * store.config.json added at push time: the version (from app.json) and the
 * review phone (from the environment), plus the App Review demo account.
 *
 * Apple requires a phone number for the review contact. Everything else lives
 * in store.config.json; this reads that and adds the number from the
 * environment, so pushing looks like:
 *
 *   KP_REVIEW_PHONE="+91 …" KP_REVIEW_DEMO_USERNAME="…" \
 *   KP_REVIEW_DEMO_PASSWORD="…" npx eas-cli metadata:push
 */
const config = require('./store.config.json');
const app = require('./app.json');

// The App Store version the listing is pushed to is always the app's own:
// Apple refuses the version step without one, and a hand-copied number would
// drift from app.json the first release somebody forgot it.
config.apple.version = app.expo.version;

const phone = process.env.KP_REVIEW_PHONE;
if (!phone) {
  throw new Error('Set KP_REVIEW_PHONE (the App Review contact number) before pushing metadata.');
}
config.apple.review.phone = phone;

// A demo account for App Review (added 2026-11-29 for the first submission):
// everything plays signed out, but a reviewer with an account can check sync
// and deletion without making one. Like the phone, a public repo can't hold
// it, and pushing without it would switch "Sign-in required" back off.
const demoUsername = process.env.KP_REVIEW_DEMO_USERNAME;
const demoPassword = process.env.KP_REVIEW_DEMO_PASSWORD;
if (!demoUsername || !demoPassword) {
  throw new Error(
    'Set KP_REVIEW_DEMO_USERNAME and KP_REVIEW_DEMO_PASSWORD (the App Review demo account) before pushing metadata.'
  );
}
config.apple.review.demoUsername = demoUsername;
config.apple.review.demoPassword = demoPassword;

module.exports = config;
