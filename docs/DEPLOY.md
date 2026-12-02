# OneSeat - deployment (VPS backend + Vercel web)

## Backend on a VPS

Requirements: Node 22+, `pnpm`, and a reverse proxy (nginx/Caddy) for TLS.

```bash
git clone https://github.com/Investorquab/Oneseat.git
cd Oneseat && pnpm install

cd backend
cp .env.example .env      # fill in per docs/RUNBOOK.md (mainnet)
pnpm build                # compiles to backend/dist
```

Run it with a process manager so it restarts on crash/reboot. With pm2:

```bash
npm i -g pm2
pm2 start "pnpm start" --name oneseat --cwd ./backend
pm2 save && pm2 startup
```

Or a systemd unit (`/etc/systemd/system/oneseat.service`):

```ini
[Unit]
Description=OneSeat backend
After=network.target

[Service]
WorkingDirectory=/opt/Oneseat/backend
ExecStart=/usr/bin/pnpm start
EnvironmentFile=/opt/Oneseat/backend/.env
Restart=always
User=oneseat

[Install]
WantedBy=multi-user.target
```

Notes:
- The API listens on `PORT` (default 8080). Put it behind nginx/Caddy with a domain + HTTPS, e.g.
  `https://api.oneseat.<you>`. That URL is your `VITE_API_BASE` and your `PUBLIC_URL`.
- CORS is open (`Access-Control-Allow-Origin: *`) so the Vercel site can call it. Lock it down to your
  web origin for production if you prefer (`backend/src/api.ts`, the `cors` middleware).
- Keep `oneseat.sqlite` on a persistent disk (it stores seats and tap queues). Back it up.
- The **x402 payment header is blocked in browsers** by many endpoints - the join x402 flow is designed
  for the agent/server, which is how `examples/agent` calls it.

## Web on Vercel

The web app is a static Vite build.

- **Root directory:** `web`
- **Install command:** `pnpm install` (run at repo root; Vercel handles the workspace)
- **Build command:** `pnpm build`
- **Output directory:** `dist`
- **Environment variable:** `VITE_API_BASE = https://api.oneseat.<you>` (your backend URL)

If Vercel's monorepo detection struggles, set the project root to `web/` and add a root
`vercel.json` is not required (single-page app, no rewrites needed). After deploy, set the backend's
`PUBLIC_URL` to the Vercel URL so the Telegram bot links back correctly.

## Smoke test after deploy

```bash
curl https://api.oneseat.<you>/api/health         # {"ok":true}
curl https://api.oneseat.<you>/api/config         # network: mainnet, giveaway/poll addresses set
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://api.oneseat.<you>/api/join   # 401 (no Self headers) - gate works
```

The backend banner (in logs) should show `x402 join: LIVE` and a non-empty `Attribution tag` before you
run anything you want counted.
