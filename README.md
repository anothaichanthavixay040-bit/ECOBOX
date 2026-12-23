# ECOBOX (development draft)

- `api/`: NestJS 12 API (SQLite for local development, port 3001)
- `web/`: Next.js 16 public page + admin dashboard (port 3000, forwards `/api` to the API)
- `firmware/ecobox/`: ESP32 station sketch. `firmware/simulate.sh` imitates a station when there's no hardware.
- `backend/`: the old Laravel version, kept until the new stack is confirmed. It no longer matches the database schema.

## Run locally

```sh
cd api
cp .env.example .env        # set ECOBOX_ADMIN_PASSWORD if desired
npm install
npm run db:reset            # creates the local SQLite database and demo data
npm run start:dev           # http://localhost:3001/api
```

```sh
cd web
npm install
npm run dev                 # public page http://localhost:3000 · dashboard /dashboard
```

The dashboard login is `admin@ecobox.test` with `ECOBOX_ADMIN_PASSWORD` from `api/.env`.
Add another admin: `npm run cli -- admin you@example.com` (asks for the password).

## Share public pages with ngrok

The public share instance runs separately on port 3002. It hides login and private pages, rejects private API routes and write requests (except public points-card creation), and does not expose the API port directly.

In PowerShell, from `web/`:

```powershell
$env:ECOBOX_PUBLIC_SHARE_MODE = "1"
$env:ECOBOX_NEXT_DIST_DIR = ".next-public"
npm run build
npm run start -- -p 3002
```

In another PowerShell window, configure ngrok once with your token from the ngrok dashboard, then start the tunnel:

```powershell
$ngrok = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\ngrok.exe'
& $ngrok config add-authtoken YOUR_AUTHTOKEN
& $ngrok http 3002
```

Replace `YOUR_AUTHTOKEN` locally. Keep both processes running while sharing. Do not share the ngrok token.

## User and collector accounts

Open `/login` to register or sign in as a normal user or waste collector. Accounts require email verification; collector accounts also need approval from the staff dashboard. In local development (no mail service set up), the verification link is printed in the API terminal instead of emailed. For production email, set `PUBLIC_APP_URL`, `RESEND_API_KEY`, and `MAIL_FROM` in `api/.env`.

Normal users can view their points, station storage status, approximate station map, and sorting instructions. Approved collectors can see live station status and record completed pickups. Pickup recording does not remotely unlock the station; the current ESP32 hardware has no door-lock actuator.

## Demo without hardware

```sh
cd api && npm run cli -- machine EB-SIM "Simulator"   # copy the token
../firmware/simulate.sh <token>                        # deposits + readings every 5 s
../firmware/simulate.sh <token> http://127.0.0.1:3001/api 5 <card-code>   # every other deposit earns points on that card
```

The bins fill until they refuse deposits at 95%, which triggers the dashboard alerts. Restart the script to empty them. The dashboard refreshes every 10 s.

## Connect a real ESP32

1. `cd api && npm run cli -- machine EB-001 "Landmark Vientain"` prints the device token (shown once).
2. Copy `firmware/ecobox/secrets.example.h` to `secrets.h`, then fill in the Wi-Fi details, the laptop's LAN IP (port 3001) and the token.
3. Install the Arduino libraries "HX711" (Bogdan Necula) and "LiquidCrystal I2C". Flash the sketch.
4. Calibrate: hold button 1 at power-on and read the Serial output. Set `OFFSET`, `SCALE`, `EMPTY_CM` and `FULL_CM`.
5. Points cards (optional): wire a UART QR scanner (GM65/GM861 style, 9600 8N1) TX to GPIO 39. A scan keeps the card on for 2 minutes; without a scan, deposits are guest deposits.

## Points cards

"Get a points card" on the home page makes a card with no personal data: a random code, shown as a QR on `/card/<code>`. The person bookmarks that page and holds the QR to the station scanner before dropping things in. Each deposit earns `POINTS_PER_KG` (10) points, rounded, fixed at the time it was earned. An unknown code is stored as a guest deposit, never rejected. Anyone with the link can see that card, so the code is 128 random bits.

## Staff alerts (Telegram and phone push)

Every minute the API checks each station and tells the staff Telegram group about new problems only: a bin passed 80% (schedule a pickup) or 95% (full, refusing deposits), a station went offline (no readings for 5 minutes) or came back. Each problem is sent once. What was sent is kept in `machines.alerts`, so a restart doesn't resend it. A bin can alert again only after it drops below 50% (emptied), so a noisy sensor near 95% stays quiet. If Telegram can't be reached, the message is retried the next minute. Closed slots and stations that never connected are skipped.

Setup:

1. In Telegram, open @BotFather, send `/newbot` and keep the token it gives you.
2. Make a group for the staff, add the bot, and send any message in the group.
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id` (a negative number for groups).
4. Put both in `api/.env` as `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, restart the API, then run `npm run cli -- alert-test`.

Without these two values the alerts only go to the API log.

### Phone push (installable dashboard)

The dashboard is also an installable app (PWA). Staff tap **Turn on alerts** in the dashboard header, allow notifications, and get a test alert right away. The same alerts as Telegram then pop up on that phone or computer. Tapping one opens the dashboard.

- Needs `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in `api/.env` (`npx web-push generate-vapid-keys`). Changing them turns alerts off on every phone.
- Needs HTTPS, except on `localhost`. A phone on `http://<laptop-ip>:3000` can't turn alerts on: put the site behind HTTPS (a real domain, or a tunnel such as Cloudflare Tunnel for a demo).
- iPhone: iOS 16.4 or newer, and only after Share → Add to Home Screen, opening ECOBOX from the home screen.
- Some Android phones (Xiaomi, Oppo, Vivo) stop background browsers to save battery, so alerts can arrive late. Telegram is the more reliable channel.

## API

| Who | Method | Path | Body |
|---|---|---|---|
| public | GET | `/api/machines` | Locations and compartment fill, for the public page (60 req/min per IP) |
| public | POST | `/api/users` | Creates a points card, returns `{code}` (5 per min per IP) |
| public | GET | `/api/users/{code}` | Points, kg per material, last 30 drop-offs. 404 for an unknown code |
| admin (Basic) | GET | `/api/push/key` | `{key}`: the public VAPID key for `pushManager.subscribe`, `null` if push isn't set up |
| admin (Basic) | POST | `/api/push` | A `PushSubscription` (`{endpoint, keys: {p256dh, auth}}`, https only). Saves it and sends a test alert to it |
| device (Bearer) | POST | `/api/collections` | `{event_id: uuid, collected_at?, user_code?, items: [{material, weight_kg}]}`. Retries with the same `event_id` are deduplicated. `user_code` is the scanned QR text (card URL or bare code) |
| device (Bearer) | POST | `/api/machines/readings` | `{readings: [{compartment, weight_kg, fill_level, failed?: {full, closed, nothing, lost}}]}`. `failed` = deposits that did not happen since the last post (collection reliability). Also counts as a heartbeat. Reply lists the slots staff closed: `{ok, closed: [material]}` |
| admin (Basic) | GET | `/api/dashboard/summary` | |
| admin (Basic) | POST | `/api/partners` | `{name, contact?, acceptance_notes?}` |
| admin (Basic) | POST | `/api/transfers` | `{machine_id, partner_id, material, weight_kg, transferred_at?}` |
| admin (Basic) | PATCH | `/api/transfers/{id}/confirm` | `{confirmed_kg}`. Only confirmed weight counts as recycled |
| admin (Basic) | PATCH | `/api/machines/{id}/closed` | `{closed: [material]}`, the full list of closed slots. The station refuses those within a minute |
| admin (Basic) | POST | `/api/inspections` | `{machine_id, boxes_inspected, boxes_reused}` |

`material` is one of `aluminium_can` or `plastic_bottle`. The demo stations are Landmark Vientain, Luangprabang nightmarket, Vientain train station, Thatluang park, and Vatai International Airport. Demo partners are SyncuLa ຮັບຊື້ເສດເຫຼືອຣີໄຊເຄີນ, pizaa Tropical, Pukham Cave, and Zero Watse Laos. Invalid input returns 400 with a list of messages.

## Test

```sh
cd api && npm test          # e2e against an isolated ecobox_test.sqlite file
```
