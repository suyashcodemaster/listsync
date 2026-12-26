# ListSync

> A lightweight Progressive Web App for shared sign-up lists and automatic waitlists — built for group plans, campus sports, and events where spreadsheets and WhatsApp threads get messy fast.

🔗 **Live App:** [listsync-neon.vercel.app](https://listsync-neon.vercel.app)

---

## About

Hi, I'm Suyash Sharma — a Computer Science & Engineering undergraduate at Vellore Institute of Technology.

I built **ListSync** because coordinating headcounts in group chats usually turns into copy-pasting names, losing track of who got the last spot, and manually chasing `+1`s whenever someone drops out. The goal was to keep the codebase intentionally small, flat, and easy to read — no ORMs, no Redux/Zustand, no bloated frameworks.

**Real-world tradeoff I hit while shipping it:** the first version ran on local SQLite (`better-sqlite3`) and in-memory SSE streams. When I moved it to Vercel for free hosting, neither works on stateless serverless functions (ephemeral disk + unshared memory across instances). So I migrated the database layer to **Turso (`@libsql/client`)** with write-transaction retries, swapped in-memory SSE for visibility-aware 4-second polling, and streamlined the codebase down by **~44%** (roughly 5,350 → 3,000 lines, cutting `ListPage.jsx` from 1,359 down to 608 lines) without dropping any guards or features.

## Tech Stack & Specs

- **Frontend:** React 19, Vite 8, Tailwind CSS v4 (PWA with `manifest.json` and minimal Service Worker)
- **Backend:** Node.js, Express 5 (deployed as a single Vercel Function via `api/index.js`)
- **Database:** [Turso](https://turso.tech/) (`@libsql/client` / libSQL) in production; auto-falls back to a local `file:data/listsync.db` file during development
- **Auth:** Google Identity Services (`google-auth-library`) + HMAC-SHA256 signed `HttpOnly` session cookie (`ls_session`)
- **Exports:** WhatsApp-formatted text, formula-safe RFC 4180 CSV, and PDFKit (`pdfkit` with standard Helvetica fonts bundled for serverless)
- **Deployment:** [Vercel](https://vercel.com/) (static SPA from `client/dist` + `/api/*` rewrite to Express)

## Key Features

- **Atomic Last-Spot & Idempotency Handling:** All writes run inside serialized libSQL write transactions with retry/backoff on lock conflicts, so concurrent joins for the last slot never overbook. Join requests honor `X-Idempotency-Key` (`200` replay on double-tap/retry, `409` on duplicate).
- **Eligible-FIFO Waitlist Promotion (with `+1` support):** If the list is full and Waitlist #1 needs 2 spots (`+1`) while Waitlist #2 needs 1 spot, opening a single slot promotes Waitlist #2 instead of stalling the queue. Same-millisecond ties break uniformly via random 32-hex entry IDs.
- **Organizer Controls:** Shareable `/l/:slug` links (survives the Google Sign-In redirect), lock/unlock toggle, inline capacity editor (raising promotes waitlisted entries; lowering keeps existing confirmed members intact), approval queue, and per-row removal (even while locked).
- **Domain Restrictions & Privacy:** Optional `@domain` exact-match enforcement (rejects subdomains and invalid hostnames). Participant email addresses are hidden from non-organizers and visible only to the list owner.
- **Safe Exports:**
  - **WhatsApp text** with bold header, headcount, `+1` guests, notes, waitlist block, and live join link (with clipboard fallback for WhatsApp's in-app browser).
  - **CSV** with formula-injection protection (prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` with `'`).
  - **PDF** streamed via PDFKit with filename sanitization and non-Latin-1/emoji stripping so Helvetica never crashes.
- **PWA & Live Sync:** Installable on Android/Desktop (plus iOS Share-menu hint) with visibility-aware 4-second polling, focus/online refetch, and a green banner when you get promoted off the waitlist.

## Running Locally

Requires **Node.js 22+**.

```bash
git clone https://github.com/suyashcodemaster/listsync.git
cd listsync
npm install
cp .env.example .env
```

Generate a `SESSION_SECRET` and paste it into `.env`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

For quick local testing without Google OAuth credentials yet, set `DEV_AUTH_BYPASS=true` in `.env` (strictly disabled and returns `404` whenever `NODE_ENV=production`). Leave `TURSO_DATABASE_URL` blank locally — ListSync automatically creates and initializes `data/listsync.db`.

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) (Vite proxies `/api` requests to Express on `:3000`).

To run the single-origin production-style build locally:

```bash
npm run check
npm run build
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

## Environment Variables

| Variable | Required | Notes |
| :--- | :--- | :--- |
| `SESSION_SECRET` | Yes | Random secret (`>= 32` chars required in production; server fails fast if missing/short) |
| `GOOGLE_CLIENT_ID` | For Google Sign-In | OAuth 2.0 Web Client ID (add your origins under Authorized JavaScript origins) |
| `DEV_AUTH_BYPASS` | No (`false`) | Enables quick dev login locally; hard-blocked (`404`) when `NODE_ENV=production` |
| `NODE_ENV` | Prod only | Set to `production` on HTTPS hosts (`Secure` cookies + strict secret checks); leave unset locally on `http://localhost` |
| `TURSO_DATABASE_URL` | On Vercel | `libsql://...` database URL (auto-injected by the Vercel Turso integration) |
| `TURSO_AUTH_TOKEN` | On Vercel | Turso auth token (auto-injected by the Vercel Turso integration) |
| `PORT` | No (`3000`) | Local server port |

## API Overview

| Method & Path | Access | Purpose |
| :--- | :--- | :--- |
| `GET /api/auth/me` | Public | Current user session + auth configuration flags |
| `POST /api/auth/google` | Public | Verify Google ID token, upsert user, set `ls_session` cookie |
| `POST /api/auth/dev-login` | Dev only | Local test login (`404` in production or when bypass is off) |
| `POST /api/auth/logout` | Any | Clear session cookie |
| `GET /api/lists/mine` | Auth | Dashboard lists (`created` and `joined`) with live counts |
| `POST /api/lists` | Auth | Create a new list |
| `GET /api/lists/:slug` | Auth | List detail & rosters (`pending` and emails restricted to organizer) |
| `PATCH /api/lists/:slug` | Organizer | Update capacity, lock, approval, `+1`, or domain rules |
| `POST /api/lists/:slug/entries` | Auth | Join list (supports `X-Idempotency-Key`) |
| `PATCH /api/lists/:slug/entries/:id` | Owner | Edit display name, `+1` guest, or 30-char note |
| `DELETE /api/lists/:slug/entries/:id` | Owner / Org | Leave or remove entry (auto-promotes eligible waitlist) |
| `POST /api/lists/:slug/entries/:id/review` | Organizer | Approve or reject a pending entry |
| `GET /api/lists/:slug/export` | Organizer | Export as `?format=whatsapp\|csv\|pdf` |

## Project Structure

```text
listsync/
├── .github/workflows/
│   └── ci.yml                 # Node syntax checks, Vite build, and Vercel entrypoint check
├── api/
│   └── index.js               # Vercel Serverless Function entrypoint exporting Express app
├── server/
│   ├── app.js                 # Express 5 app, validation, REST routes, local SPA fallback
│   ├── auth.js                # Google token verification, HMAC session cookie, dev guard
│   ├── db.js                  # Lazy @libsql/client setup (Turso / local file) & tx retries
│   ├── listService.js         # Atomic list, capacity, approval & FIFO waitlist logic
│   └── exportService.js       # WhatsApp text, formula-safe CSV & PDFKit streaming
├── client/
│   ├── index.html             # App shell, Google Identity script, PWA & SEO meta tags
│   ├── vite.config.js         # Vite + Tailwind v4 config & /api dev proxy
│   ├── public/                # manifest.json, sw.js, icons, logo, privacy.html, terms.html
│   └── src/
│       ├── main.jsx           # React root & Service Worker registration
│       ├── index.css          # Tailwind v4 entry & base mobile styles
│       ├── api.js             # Thin fetch wrapper (credentials, idempotency, error parsing)
│       ├── App.jsx            # History API router, auth gate & compact PWA install banner
│       ├── components/        # AuthGate.jsx, EntryForm.jsx, ExportBar.jsx
│       └── pages/             # DashboardPage.jsx, CreateListPage.jsx, ListPage.jsx
├── .env.example               # Environment variable template
├── vercel.json                # Build config, pdfkit font includeFiles & rewrites
└── package.json               # Scripts (dev, build, start, check) & Node engine requirement
```

## Notes / Known Limitations

- Real-time updates on Vercel use **4-second visibility-aware polling** rather than persistent WebSockets/SSE to stay zero-cost on serverless functions.
- Automated verification covers the full backend matrix (concurrent stampede, idempotency, eligible-FIFO `+1` promotion, domain/approval/lock/privacy guards, and formula-safe exports) plus production builds; Google OAuth brand verification is pending Search Console propagation.

## Contact

- **Email:** [sharma.suyash.in@gmail.com](mailto:sharma.suyash.in@gmail.com)
- **LinkedIn:** [linkedin.com/in/suyashsharmadev](https://linkedin.com/in/suyashsharmadev)
- **GitHub:** [@suyashcodemaster](https://github.com/suyashcodemaster)

## License

[MIT](LICENSE)
