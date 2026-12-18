# Phaseline access

Set REDIS_URL (Redis 6.2 or newer for GETDEL), DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and DISCORD_REDIRECT_URI on the server. Register the exact HTTPS callback URL ending in /api/callback with Discord. The configured origin must match the board origin. Keep Vercel system environment variables enabled. Production requires VERCEL=1 and a single valid x-vercel-forwarded-for address from Vercel ingress. Keep callback query strings and cookie headers out of log drains.

For local development use http://localhost:3000/api/callback and npm run dev. Leave VERCEL unset. Without REDIS_URL the single process uses InMemoryBanStore for bans, profiles, OAuth transactions and sessions. Restarting clears it. Shared boards still need Redis.

## Proposed bot contract

Use the same Redis database. Set phaseline:ban:ip:<address> or phaseline:ban:discord:<id> to 1. A key?s existence blocks access. DEL removes a restriction. Use canonical lowercase compressed IPv6, convert IPv4-mapped IPv6 to dotted IPv4 and keep Discord snowflakes as decimal strings. Confirm these prefixes with the bot maintainer before launch. No bot or guild joining is enabled.

OAuth transactions expire after five minutes and sessions after seven days. Account profiles live at phaseline:user:<id>. Profiles and permanent bans have no automatic expiry. Complete the legal entity and retention fields in api/_pages.js and align deletion procedures with the policy before publishing.

Run node --test access.test.js for isolated checks using fake credentials and mocked provider responses.
