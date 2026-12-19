# Phaseline security review

Scope: `api/`, `js/` and `vercel.json` on branch `council/3b41dd40/claude`, starting from commit `7c8acbe`. Line numbers refer to the files after the fixes.

Tests: `npm ci` then `node --test`. The baseline was 21 passing tests. The branch has 58, all passing. The new tests use an in-process fake Redis (`tests/_redis.js`) and a local stand-in for the Vercel Blob API (`tests/_setup.js`), so they need no network, Redis server or secrets. Each regression test below was run against the old code and failed before the fix.

No secrets were added, committed or logged. Test tokens are random per run.

## Fixed findings

### 1. Deleting a shared board could delete other boards' images (High)

- **Where:** `api/boards.js:59` (filter), helper at `api/boards.js:9-14`
- **Impact:** `DELETE /api/boards` passed every `m:file.*` URL on the board to `del()`. Any editor can set `m:file.*` to any blob URL in the store, because `cleanOps` only checks that the URL is on a `*.public.blob.vercel-storage.com` host. An editor could point a board at another board's images, then the owner's delete would remove them from the shared store. The same thing happened by accident when a board copied from another shared board kept the old board's image URLs.
- **Fix:** Only URLs that are `https:`, on a Vercel Blob public host and whose path starts with `/boards/<id>-` are deleted. That is the exact shape `api/image.js` creates with `addRandomSuffix`. Board ids are a fixed 12 characters, so one id cannot be a prefix of another.
- **Test:** `tests/boards-delete.test.js`. A board holding its own blob, another board's blob and a lookalike host deletes only its own blob. A wrong owner token deletes nothing.
- **Remaining risk:** Foreign blobs referenced by a deleted board are left in place. They are removed when their own board is deleted. Blobs from boards that simply expire after 60 days are not deleted by anything. That cleanup gap was there before and is out of scope.

### 2. No Origin check on board create, board delete or image upload (Medium)

- **Where:** new `api/_origin.js:3-6`, used at `api/boards.js:23`, `api/boards.js:51` and `api/image.js:13`
- **Impact:** These endpoints relied on the `SameSite=Lax` session cookie alone. Same-site pages (for example another app on a sibling subdomain, or an injected page on the same registrable domain) could share boards, use up the create rate limit and board quota, or upload images with a leaked edit key in the victim's session.
- **Fix:** Return 403 unless `Origin` equals `new URL(DISCORD_REDIRECT_URI).origin`, the same rule `api/account.js:108` and `api/_miro.js:60` use. A missing or `null` Origin is refused, as is an unset `DISCORD_REDIRECT_URI`. The session check runs first, so signed-out callers still get 401. Browsers send `Origin` on same-origin `POST` and `DELETE`, so the app's own `fetch` calls in `js/live.js` are unaffected.
- **Test:** `tests/origin-check.test.js`. Foreign, lookalike, `http:`, `null` and missing origins get 403. The app origin creates a board, deletes it and uploads an image.
- **Remaining risk:** Preview deployments on other hostnames now get 403 for share, delete and upload, which `/api/account` already did. `dev.js` serves its own `/api/image`, so local development is unchanged.

### 3. No Content Security Policy or global security headers (Medium)

- **Where:** `vercel.json:16-36`
- **Impact:** The app renders a lot of user content through `innerHTML`. Escaping looked correct in this review, but with no CSP a single missed `esc()` would become script execution with the user's session. There was also no `nosniff`, referrer or permissions policy on most responses.
- **Fix:** A `/(.*)` header rule placed first in `vercel.json`:
  - `default-src 'self'`
  - `script-src 'self'` plus the SHA-256 hashes of the two inline scripts in `api/_pages.js` (sign-in page and legal pages). The app shell has no inline script.
  - `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`. Inline styles are needed for the `style="--c:…"` colour variables rendered across `js/`.
  - `font-src https://fonts.gstatic.com`
  - `img-src 'self' data: blob: https://cdn.discordapp.com https://*.public.blob.vercel-storage.com`
  - `connect-src 'self' data: blob: https://*.public.blob.vercel-storage.com`. The plan listed only `'self'` and `wss`. `js/assets.js:33-39` and `:96` fetch board images from Blob storage, `data:` and `blob:` URLs, so those were added. Same-origin `wss:` is covered by `'self'` in current browsers.
  - `form-action 'self' https://discord.com`, `frame-ancestors 'none'`, `base-uri 'none'`, `object-src 'none'`
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- **Test:** `tests/headers.test.js`. Renders every page from `api/_pages.js`, hashes each inline script and checks the hash is in `script-src`. It also checks that `script-src` has no `unsafe-inline`, `unsafe-eval` or wildcards, that the shell has no inline script or inline handler, and that each other directive and header is present. If someone edits an inline script without updating the hash, this test fails.
- **Remaining risk:**
  - **Manual browser check still to do.** Board load, sign-in, Miro import and a live session need checking with the console open at 390 and 1440 wide on a Vercel preview. That could not be done here because `dev.js` does not apply `vercel.json` headers and sign-in needs Discord.
  - The inline script hashes are stable across CRLF and LF checkouts, because JavaScript template literals normalise line endings.
  - `api/_pages.js` already sets `referrer-policy: no-referrer` (and `same-origin` on the sign-in page). Check on the preview which value wins. If Vercel's config header replaces the function header, those pages get the weaker global value.

### 4. Rate-limit key could lose its TTL and lock a caller out permanently (Low)

- **Where:** `api/_store.js:36`
- **Impact:** `allow()` ran `INCR` and then `EXPIRE` only when the count was 1. If the function died between the two calls, or `EXPIRE` failed, the key stayed forever. Once over the limit, that IP or user was blocked from that action until someone deleted the key by hand.
- **Fix:** When a caller is over the limit, check `PTTL`. If the key has no TTL (`-1`), set it. The plan's other option, `MULTI` with `EXPIRE NX`, was not used. `allow()` is also called with the in-memory fallback store in `api/_access.js`, which has no `multi()`, and `EXPIRE NX` needs Redis 7. The extra `PTTL` call only happens on over-limit requests.
- **Test:** `tests/ratelimit.test.js`. A key at 50 with no TTL gets a full TTL on the next call. The window reopens after expiry. An existing TTL is not extended. The in-memory store recovers the same way.
- **Remaining risk:** A key without a TTL still counts up until the caller first goes over the limit. That is harmless, because the TTL is set at that point.

### 5. Miro proxy fetches had no timeout and the board body had no size cap (Low)

- **Where:** `api/miro.js:52`, `:60`, `:104` (timeouts) and `api/miro.js:106-107` (cap)
- **Impact:** A slow or stalled Miro response held the function open until the 30-second platform limit. The board and items responses were read with `r.text()` with no limit, so a very large response could use up function memory.
- **Fix:** `signal: AbortSignal.timeout(8000)` on all three upstream fetches, matching `api/_miro.js:39`. Board and page responses go through the existing `capped()` reader (4 MB) and return 413 when over the limit. The SSRF guards are unchanged: https only, Miro host allowlist on every hop, at most 3 redirects, auth header only to `api.miro.com`, images limited to PNG, JPEG, WebP and GIF (no SVG).
- **Test:** `tests/miro-limits.test.js`. A streamed 4 MB + 10 byte body with no `content-length` returns 413. An oversized declared length returns 413. A normal body passes through unchanged. All three fetches carry an `AbortSignal`, and a timeout returns 502. A redirect to `169.254.169.254` is still refused.
- **Remaining risk:** None known.

## Verified and covered by new tests, no code change

The permissions matrix and live-session lifecycle are documented in `docs/security/permissions.md`. `tests/permissions-matrix.test.js` (8 tests) and `tests/live-lifecycle.test.js` (7 tests) cover them without changing `api/live.js`. No new defect was found.

- Signed-out, forged-cookie and revoked-generation callers get 401 from every API. Banned Discord IDs and IPs get 403.
- The edit key and owner token are separate. Only the owner deletes, only the editor uploads, and both are stored as SHA-256 and compared with `timingSafeEqual`.
- The WebSocket upgrade needs a session, the app Origin and the exact path. Viewer `ops` are dropped. A missing board closes with 4004 and a malformed or repeated `hello` closes with 4000. Board deletion ends every member's session. Account revocation closes only that account's sockets with 4003. A session removed after connecting is closed on the 15-second re-check.

## Checked and found sound

- **Session cookie:** `__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 7-day `Max-Age` (`api/_access.js:109-110`). Secrets are 32 random bytes and stored only as SHA-256.
- **Discord OAuth:** random `state` bound to a per-browser nonce, PKCE S256, 5-minute single-use transaction read with `GETDEL`, duplicate `state` or `code` parameters rejected (`api/_discord.js:33-40`, `:60-67`).
- **Redirect after sign-in:** strict allowlist regex, only `/` and `/#/b/…` or `/#/join/…` (`api/_discord.js:22-24`). No open redirect.
- **XSS escaping:** user strings that reach `innerHTML` go through `esc()` (`js/render.js:4`). Colours are validated before use in `style`. Miro HTML is reduced to text.
- **WebSocket:** Origin, session, ban and path checked on upgrade (`api/live.js:211-220`), plus periodic re-verification and revocation.
- **Error responses:** API errors are short fixed strings with `cache-control: no-store`. No stack traces or upstream bodies are returned.
- **Image upload:** magic-byte type check, 4.3 MB limit, server-chosen path and content type.
- **Miro OAuth grant:** encrypted at rest with AES-GCM, bound to the session, removable (covered by the existing `miro-auth.test.js`).

## Informational, left unchanged

- **Miro client secret in the token URL** (`api/_miro.js:33-36`). The authorization-code exchange puts `client_id`, `client_secret` and `code` in the query string, which Miro's documentation shows. The refresh exchange already sends them in the body. Query strings can end up in proxy or provider logs. Moving the code exchange to a form body is probably safe, but it was left alone until it can be tested against Miro. **Owner decision.**

## Unverified observations

These were not confirmed and nothing was changed.

- `POST /api/login` has no Origin check. A cross-site form could start a Discord sign-in for the visitor, which at most signs them into their own account. Low.
- Images uploaded for boards that expire after 60 days without activity are never deleted from Blob storage. This is a cost and retention issue, not an access one. The partner's privacy and retention work should note it.
- Any signed-in user who knows a board id can join it as a viewer and post chat. This is by design (link sharing). Listed so the owner can confirm it.
