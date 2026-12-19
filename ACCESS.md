# Phaseline access

Set REDIS_URL (Redis 6.2 or newer for GETDEL), DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and DISCORD_REDIRECT_URI on the server. Register the exact HTTPS callback URL ending in /api/callback with Discord. The configured origin must match the board origin. Keep Vercel system environment variables enabled. Production requires VERCEL=1 and a single valid x-vercel-forwarded-for address from Vercel ingress. Keep callback query strings and cookie headers out of log drains.

For local development use http://localhost:3000/api/callback and npm run dev. Leave VERCEL unset. Without REDIS_URL the single process uses InMemoryBanStore for bans, profiles, OAuth transactions and sessions. Restarting clears it. Shared boards still need Redis.

## Proposed bot contract

Use the same Redis database. Set phaseline:ban:ip:<address> or phaseline:ban:discord:<id> to 1. A key?s existence blocks access. DEL removes a restriction. Use canonical lowercase compressed IPv6, convert IPv4-mapped IPv6 to dotted IPv4 and keep Discord snowflakes as decimal strings. Confirm these prefixes with the bot maintainer before launch. No bot or guild joining is enabled.

OAuth transactions expire after five minutes and sessions after seven days. Account profiles live at phaseline:user:<id>. Profiles and permanent bans have no automatic expiry. Complete the legal entity and retention fields in api/_pages.js and align deletion procedures with the policy before publishing.

## DISCORD_LOGIN_WEBHOOK_URL

Create a Discord webhook in a private admin channel and copy its URL. In Vercel project settings add DISCORD_LOGIN_WEBHOOK_URL to Production as a server-only Sensitive environment variable. Redeploy the production build. Use a separate test webhook for non-production or leave the variable unset to disable notifications. Never expose the URL to the client or logs. No other new environment variables are required.

## Account storage

The ban bot should write only the ban prefixes above. Leave these application keys alone.

| Redis key | Contents |
| --- | --- |
| phaseline:user:<id> | Discord identity, Phaseline name and login history summary |
| phaseline:prefs:<id> | Board, interface, hints and motion preferences |
| phaseline:session:<digest> | Seven-day session, upgraded from a bare Discord ID without extending expiry |
| phaseline:sessions:<id> | Set of session digests, pruned on account reads |
| phaseline:generation:<id> | Persistent revocation counter, retained after deletion to invalidate unindexed sessions |
| phaseline:notify:<id>:<digest> | Five-minute login notification deduplication marker |
| phaseline:notifications:<id> | Short-lived set of notification keys for deletion |
| phaseline:rate:account:<id> | Account write limit, retained through deletion |

Global logout and deletion publish the revoked generation on phaseline:revoke. Neither operation removes board documents or bans. Login counts start at rollout. Existing profiles keep their original join date.

## Retention and deletion

Profiles and preferences have no automatic expiry. Account deletion removes both, the connected Miro grant, indexed notification markers and the session index. It deletes known sessions and revokes any remaining sessions. The browser clears cached account settings on that device. Encrypted Miro grants otherwise expire 60 days after authorization or refresh, or can be removed by disconnecting.

The five-minute notification limit applies to Redis deduplication markers. Each new marker refreshes the index expiry. Webhook delivery is optional and best effort. Phaseline does not delete messages already posted to Discord.

Deleting an account leaves local boards and shared boards intact. Deleting a library card removes the local board and its versions. Shared boards expire in Redis 60 days after creation or the last successful expiry refresh on a live join, including a viewer joining. A join also refreshes existing chat. Chat keeps the latest 50 messages, but a newly created chat list can lack an expiry until the next join.

Uploaded images are public by URL. They persist independently of board expiry. Deleting a shared board with its owner key removes the board and chat and attempts to delete referenced images. Unreferenced images and failed deletions can leave public files behind. No scheduled cleanup sweep runs.

See [Privacy and retention review](docs/security/privacy-retention.md) for evidence and outstanding decisions.

## Verification

Run `node --test access.test.js account.test.js miro-auth.test.js` for isolated checks with fake credentials, an in-memory store and mocked provider responses. These checks do not exercise deployed Redis transactions, distributed socket revocation or real webhook delivery. Verify those separately in staging with a test channel and two signed-in browsers.
