# Phaseline permissions

This is the intended access model for Phaseline's server, checked against the code on branch `council/3b41dd40/claude`. Every row is covered by `tests/permissions-matrix.test.js` or `tests/live-lifecycle.test.js`, which use separate test identities against an in-process fake Redis.

## Roles

| Role | How you get it | Stored as |
| --- | --- | --- |
| Signed out | No valid `__Host-phaseline` cookie, or the session expired, was signed out or belongs to an older generation | nothing |
| Banned | Discord ID or IP address listed under `phaseline:ban:*` | ban key, checked on every request |
| Authenticated | Discord sign-in, session cookie valid for 7 days | `phaseline:session:<sha256>` with `gen` matching `phaseline:generation:<id>` |
| Board viewer | Authenticated and knows the 12-character board id | nothing; any authenticated user can join a board as a viewer |
| Board editor | Holds the board's edit `key` (part of the edit link) | SHA-256 of the key in the board hash |
| Board owner | Holds the board's `owner` token (kept only by the browser that shared the board) | SHA-256 of the token in the board hash |

Editor and owner are separate tokens. The owner token alone cannot edit or upload, and the edit key cannot delete the board.

## HTTP endpoints

| Action | Signed out | Banned | Authenticated | Viewer | Editor | Owner | Other checks |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET /` and app pages | sign-in page | 403 page | app | app | app | app | |
| `GET /api/account` | 401 | 403 | own account only | | | | |
| `POST /api/account` | 401 | 403 | own account only | | | | Origin, CSRF header, JSON content type, 30/min |
| `GET /api/boards` | 401 | 403 | 200 | | | | |
| `POST /api/boards` (share) | 401 | 403 | 200, gets id, key and owner | | | | Origin, 10/hour per IP, 100 boards max |
| `DELETE /api/boards` | 401 | 403 | 403 | 403 | 403 | 200 | Origin; deletes only blobs under `/boards/<id>-` |
| `POST /api/image?b=<id>` | 401 | 403 | 403 | 403 | 200 | 403 | Origin, 80/hour per IP, 80 images per board, PNG/JPEG/WebP magic bytes |
| `GET /api/miro` | 401 | 403 | 200 with own token or own Miro grant | | | | 30/min per IP and token |
| `POST /api/miro` (connect, disconnect) | 401 | 403 | own grant only | | | | Origin, `x-phaseline: miro` |

Signed out means 401 from every API. A forged cookie, an expired session and a session from a revoked generation are all treated as signed out. Malformed board ids are rejected with 400 before any lookup.

## Live sessions (`/api/live`)

| Stage | Rule | Result on failure |
| --- | --- | --- |
| Upgrade | Valid session, not banned | HTTP 401 or 403 |
| Upgrade | `Origin` equals the origin of `DISCORD_REDIRECT_URI` | HTTP 403 |
| Upgrade | Path is exactly `/api/live` and Redis is configured | HTTP 403 |
| `hello` | Board id matches `^[a-z0-9]{12}$`, one hello per socket | close 4000 |
| `hello` | Board exists | `end` message, close 4004 |
| Membership | Correct edit key gives `edit: true`, anything else joins as viewer | |
| Viewer messages | Cursor, selection, ping and chat are relayed; `ops`, `drag` and `show` are dropped | |
| Board deleted | Owner deletes the board | every member gets `end`, close 4004 |
| Sign-out everywhere or account delete | `phaseline:revoke` published with the account generation | that account's sockets close 4003, others stay open |
| Session expiry or sign-out | Re-checked every 15 seconds | close 4003 |
| Flooding | 120-message budget refilled at 60 per second, 1.5 MB max frame, 2.5 MB board size | messages dropped, `full` message |

## Known gaps in the model

- Board ids act as view links. Anyone signed in who learns an id can watch the board and post chat. That is the intended link-sharing design and the id has about 60 bits of entropy.
- The owner token only lives in the sharing browser. Losing it means the board can only expire (60 days without activity), not be deleted early.
- The Origin check uses `DISCORD_REDIRECT_URI`. Preview deployments on other hostnames get 403 on share, delete, upload and account changes, as `/api/account` already did.
