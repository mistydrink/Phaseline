# Privacy and retention review

## Decisions for misty

Supply the operator's legal name for `[Legal entity]` in the terms at `api/_pages.js:53` and privacy notice at `api/_pages.js:62`. Set the account and ban retention policy for `[retention period]` at `api/_pages.js:72`. Profiles persist until deletion and bans can survive it. A single fixed period would misdescribe the current implementation.

Decide how long public images and Discord channel messages should remain available. The privacy notice does not give either period. The notice and runtime are unchanged. A Vercel cron sweep for expired-board images is deferred. It would need a way to identify each board's uploads after its Redis record expires and retry failed deletions.

## Comparison with the privacy notice

| Notice | Implementation and remaining risk |
| --- | --- |
| Account and sessions, `api/_pages.js:62,66,68,72` | Profile and preference writes set no expiry. Sessions last seven days. Deletion removes the profile, preferences, connected Miro grant and known sessions. A persistent generation counter revokes unindexed sessions. Bans and rate limits survive deletion. See `api/_discord.js:83-91`, `api/_access.js:128-139` and `api/account.js:78-91`. |
| Sign-in notifications, `api/_pages.js:64` | The notice promises every login sends a message. Delivery can be disabled, suppressed or fail. The payload also includes the login count. Redis markers last five minutes and the index expiry refreshes on insertion. Deletion clears indexed markers but leaves channel messages readable. See `api/_discord.js:106-151` and `api/account.js:84-85`. |
| Local boards and imports, `api/_pages.js:70` | Account deletion clears account settings in the current browser and leaves local boards intact. Library deletion removes the local board and versions. Connected Miro grants have the stated 60-day lifetime after authorization or refresh. See `js/account-forms.js:17-20`, `js/prefs.js:137-145`, `js/home.js:133-137`, `js/store.js:115-118` and `api/_miro.js:7,66,93,113`. |
| Shared boards and chat, `api/_pages.js:70` | The notice omits the rolling 60-day board expiry. Creation and live joins set it, including viewer joins. A join refreshes chat only if the list exists. The first message can create a list without expiry, leaving up to 50 messages after board expiry if nobody rejoins. See `api/boards.js:38-39`, `api/_store.js:4,29-30` and `api/live.js:116-127,160`. |
| Uploaded images, `api/_pages.js:70-72` | The notice omits public URL access and independent storage. The one-year cache setting is not a deletion deadline. Owner deletion attempts to remove referenced blobs and ignores storage errors. Board expiry, local removal and account deletion do not trigger blob cleanup. See `api/image.js:25`, `api/boards.js:43-56` and `vercel.json`. |

## Verification

After `npm ci`, all 21 baseline tests passed with `node --test access.test.js account.test.js miro-auth.test.js`. Both `npm audit` and `npm audit --omit=dev` reported zero vulnerabilities across 39 audited packages.

Deletion and session coverage is in `account.test.js:148,177,254`, webhook coverage in `account.test.js:63,194,210,237` and grant coverage in `miro-auth.test.js:22`. Board, chat and image retention were traced in source. These tests do not verify deployed Redis expiry, blob removal or Discord channel retention.
