# ReachInbox Email Scheduler

Full-stack email scheduling assignment using React + Vite, Express + TypeScript, PostgreSQL/Prisma, Redis/BullMQ, Nodemailer/Ethereal, Slack OAuth, Elasticsearch and a protected BullMQ dashboard.

## Architecture

1. The React dashboard signs in with Google OAuth and sends authenticated requests to Express using the session cookie.
2. Campaigns, sender accounts, recipients, schedule times, status and event history are stored in PostgreSQL through Prisma.
3. BullMQ stores delayed email jobs in Redis. Redis uses AOF and a Docker volume, so delayed jobs survive ordinary API/worker restarts.
4. The worker atomically claims each scheduled-email row, reserves a sender-wide Redis rate slot, then sends through the selected transport.
5. A separate BullMQ index queue updates Elasticsearch. Queue retries provide eventual indexing; startup recovery also re-enqueues queued emails.
6. Slack OAuth tokens are encrypted with AES-256-GCM and stored per user. Slack notification failures are logged and do not stop sending.

## Requirements

- Node.js 20+ (Node 22 recommended)
- npm
- Docker Desktop
- Google OAuth credentials
- Optional Slack OAuth credentials and Elasticsearch (Docker Compose includes Elasticsearch)

## Windows PowerShell setup

From the project root:

```powershell
Copy-Item backend/.env.example backend/.env
```

Edit `backend/.env` locally. Do not share it or commit it. Generate `SESSION_SECRET` with a long random string and `ENCRYPTION_KEY` as exactly 64 hexadecimal characters (32 random bytes).

Start services:

```powershell
docker compose up -d postgres redis elasticsearch
```

Backend:

```powershell
cd backend
npm ci
npx prisma generate
npx prisma migrate deploy
npm run dev
```

Frontend (new terminal):

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5174`. This project pins the frontend to port 5174 so it cannot collide with another Vite app using 5173. Google OAuth callback must match `GOOGLE_CALLBACK_URL` exactly. Configure Google OAuth redirect URI as `http://localhost:5000/api/auth/google/callback` for local development. Successful and failed Google authorization return only to the configured `FRONTEND_URL`; change it deliberately if you use another frontend origin.

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `REDIS_URL` | Redis connection; defaults to localhost:6379 |
| `FRONTEND_URL` | Default frontend origin and OAuth callback fallback; production redirect destination |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | Google OAuth |
| `SESSION_SECRET` | Express session signing key (32+ characters) |
| `ENCRYPTION_KEY` | AES-256-GCM key, 64 hex characters |
| `EMAIL_TRANSPORT` | `ethereal` (safe demo default) or `smtp` |
| `ETHEREAL_EMAIL`, `ETHEREAL_PASSWORD` | Optional persistent Ethereal test credentials; otherwise Nodemailer creates a test account |
| `WORKER_CONCURRENCY` | Number of concurrent BullMQ processors; default 5 |
| `MIN_SEND_DELAY_SECONDS` | Enforced minimum spacing between sends per sender; default 10 seconds |
| `DEFAULT_HOURLY_LIMIT` | Default campaign cap; default 50 |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_CALLBACK_URL` | Slack OAuth; callback `/api/slack/callback` |
| `ELASTICSEARCH_URL`, `ELASTICSEARCH_USERNAME`, `ELASTICSEARCH_PASSWORD` | Elasticsearch endpoint and optional basic auth |

## Ethereal demo and real SMTP

The default `EMAIL_TRANSPORT=ethereal` routes delivery to Ethereal's test inbox, not recipients' real inboxes. The backend logs an Ethereal preview URL for each sent test message. In Ethereal mode, saved sender accounts provide the visible From address and rate-limit identity; their saved SMTP passwords are not used by the Ethereal transport. To use real sender SMTP accounts, deliberately set `EMAIL_TRANSPORT=smtp`; this mode is not the default and should only be enabled after confirming the recipients and permission to send.

## Scheduling, persistence and restart behavior

- Email rows and their idempotency keys are committed to PostgreSQL before queueing.
- BullMQ jobs use the scheduled-email database ID as the job ID, avoiding duplicate queue entries for the same row.
- Redis AOF plus the `redis_data` volume persist delayed jobs.
- On backend startup and Redis reconnect, the recovery routine resets stale `SENDING` rows and re-adds missing jobs from PostgreSQL. This also repairs a DB/Redis enqueue gap. If a queue bulk-add fails, the API keeps the campaign rows in `QUEUED` and returns HTTP 202 instead of marking them failed or dropping them.
- The worker uses an atomic PostgreSQL status claim so two workers cannot normally claim the same row concurrently.
- A stable SMTP `Message-ID` is used for retries. SMTP does not provide a true exactly-once transaction: if SMTP accepts a message and the process crashes before PostgreSQL records `SENT`, a restart may resend it. The implementation minimizes this window but cannot eliminate it across SMTP and PostgreSQL.

## Delay, concurrency and 1000+ recipients

- `WORKER_CONCURRENCY` controls active processors (default 5).
- `MIN_SEND_DELAY_SECONDS` enforces a Redis-backed minimum interval for each sender even when multiple workers or instances are running.
- The effective sender hourly cap is the minimum of the campaign limit and that sender account's limit.
- Redis Lua reserves hourly capacity atomically across workers. When capacity is exhausted, the job is moved to the next available hour rather than dropped. The same sender's sends are spaced by the configured minimum.
- Scheduling 1000+ recipients creates PostgreSQL rows and delayed BullMQ jobs in bulk. The worker drains them at the configured spacing and hourly caps; they are not all sent immediately. Campaign creation may take longer for very large lists, and Redis/PostgreSQL disk usage grows with queued work.
- Existing campaign scheduling preassigns senders round-robin and estimates hourly buckets. The worker-side Redis gate is authoritative for actual delivery and safely defers jobs when the estimate is exceeded.

## Slack notifications

To configure the Slack integration:

1. Create a Slack app at <https://api.slack.com/apps> and select the workspace for testing.
2. Under **OAuth & Permissions**, add the bot token scopes `chat:write` and `incoming-webhook`.
3. Add the exact value of `SLACK_CALLBACK_URL` to **Redirect URLs** (local default: `http://localhost:5000/api/slack/callback`), then save the URL.
4. Install or reinstall the app to the workspace so the requested scopes and incoming webhook are granted.
5. Copy the app's client ID and client secret into `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` in `backend/.env`. Set `SLACK_CALLBACK_URL` to the same redirect URL registered in Slack. Keep `ENCRYPTION_KEY` configured; it encrypts each user's stored Slack token. Never share or commit `.env`.
6. Restart the backend after adding these server environment variables. Sign in to ReachInbox at `http://localhost:5174`, then select **Connect Slack** in the sidebar and authorize the app. A successful connection can be disconnected and reconnected from the same control.
7. To test a notification safely, use the default `EMAIL_TRANSPORT=ethereal` and a low campaign hourly limit, then queue enough test recipients using the same sender to exceed the limit. The worker delays excess jobs and posts one notification per sender/user/hour to the channel selected during Slack installation. Check the worker logs if Slack rejects the message. Slack credentials are optional; without them, the email worker continues normally and the dashboard indicates Slack is not configured.

The hourly limit is enforced by Redis across workers. Failed Slack API requests are logged and their notification claim is released so a later limit encounter can retry. Disconnecting Slack does not interrupt email jobs.

## Elasticsearch and consistency

Set `ELASTICSEARCH_URL` (Compose exposes `http://localhost:9200`). Scheduled and sent/failed status updates enqueue index jobs in Redis. The index queue retries with exponential backoff; indexing is idempotent by scheduled email ID. PostgreSQL remains the source of truth. Elasticsearch is a derived search index and can lag temporarily while retries run. Search is available from the dashboard; if Elasticsearch is not configured or unavailable, the API returns a clear service error rather than silently returning incomplete search results.

## BullMQ dashboard

After signing into ReachInbox, choose **Queue Dashboard** in the sidebar or visit `http://localhost:5000/admin/queues`. The dashboard uses the existing authenticated app session; there is no separate Basic Auth prompt or dashboard password. Unauthenticated requests receive HTTP 401. Bull Board is read-only and displays waiting, delayed, active, completed and failed jobs, including job details and errors.

## API overview

- `GET /api/auth/google`, `GET /api/auth/me`, `POST /api/auth/logout`
- `POST /api/campaigns`, `GET /api/campaigns`, `POST /api/campaigns/:id/schedule`
- `POST /api/campaigns/:id/pause|resume|cancel`
- `GET /api/emails/scheduled`, `GET /api/emails/sent`, `GET /api/emails/search?q=...`
- `GET /api/slack/connect`, `GET /api/slack/status`, `POST /api/slack/disconnect`
- `GET /admin/queues` (protected)

## Submission checklist

- Create a private GitHub repository and invite `Mitrajit` and `Yadav036` with appropriate access.
- Commit source only; never commit `.env`, credentials, `node_modules` or build output.
- Verify Google OAuth callback, Ethereal preview, scheduling, pause/resume/cancel, Slack connect/notification, Elasticsearch search and queue dashboard.
- Demo (max 5 minutes): schedule test emails, show Scheduled/Sent dashboard, restart backend with delayed jobs pending, show future delivery/preview remains queued, and explain delay/hourly cap. Use Ethereal for the demo.
- State limitations honestly: SMTP cannot guarantee exactly-once delivery across a crash after provider acceptance; Elasticsearch is eventually consistent with PostgreSQL.
