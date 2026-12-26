<div align="center">

<img src="client/public/logo-120.png" alt="ListSync" width="88" height="88" />

# ListSync

Real-time shared sign-up lists and automatic waitlists as an installable PWA.

[![CI](https://img.shields.io/github/actions/workflow/status/suyashcodemaster/listsync/ci.yml?branch=main&style=flat-square)](https://github.com/suyashcodemaster/listsync/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/suyashcodemaster/listsync?style=flat-square)](LICENSE)

**[Live App → listsync-neon.vercel.app](https://listsync-neon.vercel.app)**

</div>

## Features

- **Atomic capacity & waitlist:** Serialized libSQL write transactions prevent overbooking, with `X-Idempotency-Key` replay protection.
- **Eligible-FIFO `+1` promotion:** When one spot opens, the first waitlisted entry that fits (party size `1` vs `2`) gets promoted automatically.
- **Organizer controls:** Shareable `/l/:slug` links, lock/unlock, inline capacity editor, approval queue, and per-row removal.
- **Domain rules & privacy:** Optional exact `@domain` restriction; participant emails are visible only to the list organizer.
- **Exports:** One-tap WhatsApp text, formula-safe CSV, and PDF downloads.
- **PWA + live sync:** Installable on mobile/desktop with visibility-aware 4-second polling and promotion banners.

## Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS v4
- **Backend:** Express 5 on Vercel Functions (`api/index.js`)
- **Database:** Turso (`@libsql/client`) in production, local `data/listsync.db` in dev
- **Auth:** Google Identity Services + HMAC-signed `HttpOnly` session cookies

## Local Development

Requires **Node.js 22+**.

```bash
git clone https://github.com/suyashcodemaster/listsync.git
cd listsync
npm install
cp .env.example .env
```

Set `SESSION_SECRET` (generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Set `DEV_AUTH_BYPASS=true` to test locally without Google OAuth (auto-disabled with `404` when `NODE_ENV=production`).

```bash
npm run dev      # App on http://localhost:5173 (API proxied to :3000)
npm run check    # Syntax check
npm run build    # Production build to client/dist
npm start        # Serve built app on http://localhost:3000
```

## Deployment

Configured via `vercel.json` for **Vercel + Turso**:

1. Import the repo on Vercel and connect the **Turso** integration (sets `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`).
2. Add env vars: `NODE_ENV=production`, `DEV_AUTH_BYPASS=false`, `SESSION_SECRET`, and `GOOGLE_CLIENT_ID`.
3. Whitelist your Vercel URL under **Authorized JavaScript origins** in Google Cloud Console.

## License

[MIT](LICENSE)
