# Hosting DigiSim on Cloudflare

One Cloudflare Worker (`worker/`) serves the built frontend and the API from the
same address. Accounts, projects, the parts library and photos are in one D1
database. Everything fits the Workers Free plan.

## What to create

| What | Name | How |
|------|------|-----|
| D1 database | `digisim` | `npx wrangler d1 create digisim` |
| Worker | `digisim` | created by the first deploy, on the free `workers.dev` address |
| Worker secret | `SESSION_SECRET` | `openssl rand -hex 32 \| npx wrangler secret put SESSION_SECRET` |
| Rate limits | ids 480101 to 480104 | created by the deploy from `worker/wrangler.jsonc` |

Only for deploys from GitHub Actions (each job skips itself with a notice until
the two repository secrets exist):

| What | Name | Where |
|------|------|-------|
| Repository secret | `CLOUDFLARE_API_TOKEN` | GitHub. Token permissions: Workers Scripts edit, D1 edit, on this account only |
| Repository secret | `CLOUDFLARE_ACCOUNT_ID` | GitHub |
| D1 database | `digisim-preview` | `npx wrangler d1 create digisim-preview` |
| Preview secret | `SESSION_SECRET` | `openssl rand -hex 32 \| npx wrangler preview base-config secret put SESSION_SECRET` |

No account or database ID is in the repository. Wrangler finds the database by
name in the account you are logged in to, or the one in `CLOUDFLARE_ACCOUNT_ID`.
Run `npx wrangler whoami` before creating anything.

## Run it locally

Needs Node 22.12 or later. No Cloudflare login.

```sh
cd frontend && npm ci --legacy-peer-deps && npm run build
cd ../worker && npm ci
sed "s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .dev.vars.example > .dev.vars
npm run dev
```

Open <http://localhost:8787>. For live reload while editing the frontend, keep
this running and start `npm start` in `frontend/`: it passes API calls to 8787.

## Deploy by hand

```sh
cd frontend && npm ci --legacy-peer-deps && npm run build
cd ../worker && npm ci
npm run migrate
npm run deploy
```

Or, in place of the first line, use the page that GitHub already built and tested:

```sh
gh run download <run id of Verify> --name frontend-build --dir frontend/build
```

Pushes to `main` do the same after the tests pass (`.github/workflows/verify.yml`).
Pull requests from this repository get their own address
(`.github/workflows/preview.yml`). All previews share the `digisim-preview`
database, so they never see live data, but they do see each other's.

## Roll back

- **A bad release:** `npx wrangler rollback` in `worker/` puts the previous
  version back within seconds. The database is not changed by it.
- **Bad data:** D1 keeps 7 days of history on the Free plan.
  `npx wrangler d1 time-travel restore digisim --timestamp <time>` returns the
  whole database to that moment and drops everything saved after it.
- Migrations only add. Keep it that way, so the previous release always works
  with the current database.

## The old addresses

Vercel, Netlify and Azure send every visitor on to the Cloudflare site. The
redirects are temporary ones, so browsers do not remember them. To take them
back, remove `redirects` from `vercel.json`, `[[redirects]]` from `netlify.toml`
and `routes` from `frontend/staticwebapp.config.json`.

## Sign-in

Anyone can work as a guest. The canvas is kept in their browser, and stays when
they create an account.

A sound password hash takes about 40 ms of CPU, and the Free plan allows 10 ms.
So the slow hash (PBKDF2-HMAC-SHA256, 600,000 rounds, random salt per account)
runs in the browser and the server keeps only a digest of its result. Someone
who steals the database still has to run every round for every guess. Details:
`worker/src/password.ts`.

- Sessions last 30 days, in an HTTP-only, secure, same-site cookie. The database
  holds only a keyed hash of each session token.
- Requests that change something must come from the site itself.
- Changing `SESSION_SECRET` signs everyone out. Passwords keep working.
- **There is no password reset**, because there is no email service yet. The
  sign-up form says so.

## Limits

| Limit | Value |
|-------|-------|
| One circuit | 500 KB, about 4,000 parts |
| All circuits of an account | 20 MB |
| Projects per account | 100 |
| Parts listed per project | 500 |
| Own library parts per account | 200 |
| Photos | JPEG, 300 KB each, 20 per account |
| Sign-in tries per minute | 10 per email, 60 per network address |
| Photo recognition per minute | 10 per account (not ready yet, see [the plan](photo-recognition-plan.md)) |
| Other requests per minute | 300 per account |

The Free plan allows 10 ms of CPU per request. Measured on the live site: sign-in
2 to 7 ms, a 500-part save 2 ms, a 2,000-part save 4 ms, a photo 5 to 7 ms. Only a
save near the 4,000-part limit goes over, at 10 to 17 ms. Cloudflare let those
through. If it ever stops one, the app keeps the work in the browser and tries
again.

Photos are stored in D1 because R2 is not enabled on the account. To move them,
write an R2 version of the three functions in `worker/src/imageStore.ts`.
