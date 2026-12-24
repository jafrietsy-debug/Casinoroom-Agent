# MILON Gaming Hub — Standalone WhatsApp Swipe-Reply Backend

This folder is a **completely separate backend service** for your **`milon-whatsapp-support`** Firebase project (Spark Free plan).  
It does **NOT** modify your existing live MILON Gaming Hub website (`milongaminghub.online` / `gen-lang-client-0874034779`).

## Endpoints Included

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Check Firebase + WhatsApp + Bridge config status (never exposes secrets) |
| `GET` | `/api/whatsapp/webhook` | Meta Webhook Verification (`hub.mode`, `hub.verify_token`, `hub.challenge`) |
| `POST` | `/api/whatsapp/webhook` | Receives Admin WhatsApp **Swipe-Replies** (HMAC signature check + duplicate guard + admin allowlist + `✅` confirmation reaction) |
| `POST` | `/api/bridge/player-message` | Protected by `BRIDGE_SHARED_SECRET`. Stores player message in Firestore & sends WhatsApp alert to active admins |
| `GET` | `/api/bridge/replies?playerId=...&after=...` | Protected by `BRIDGE_SHARED_SECRET`. Returns admin replies with `adminPhone` stripped |

---

## Step 1: Firebase (`milon-whatsapp-support`) Setup (Free — Spark Plan)

1. Open Firebase Console → project **`milon-whatsapp-support`**.
2. Make sure **Cloud Firestore** is created (Production mode). Do **NOT** upgrade to Blaze.
3. Paste the contents of `firestore.rules` into **Firestore → Rules** and click **Publish**.
4. Create the composite index for `messages` (or deploy `firestore.indexes.json`):
   - Collection: `messages`
   - Fields: `playerId` (Ascending), `sender` (Ascending), `createdAt` (Ascending)
5. Go to **Project Settings → Service Accounts → Generate new private key**.
   - Keep this JSON file private. Paste it **only** into Vercel's `FIREBASE_SERVICE_ACCOUNT_JSON` env variable (never in GitHub or chat!).

---

## Step 2: Deploy to a New Separate Vercel Project (Free Hobby Plan)

1. Upload/push this `milon-whatsapp-backend` folder to a **new private GitHub repo** (or connect your repo in Vercel and set **Root Directory** to `milon-whatsapp-backend`).
2. In **Vercel → Project Settings → Environment Variables**, add:

| Variable | Secret? | Value |
| --- | --- | --- |
| `FIREBASE_PROJECT_ID` | No | `milon-whatsapp-support` |
| `FIREBASE_DATABASE_ID` | No | *(leave empty for default `(default)` DB)* |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **YES** | Full JSON key from Firebase `milon-whatsapp-support` |
| `WHATSAPP_PHONE_NUMBER_ID` | No | `1532556973274905` *(test number; replace with live Number 1 ID later)* |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | No | `2089059878466348` |
| `WHATSAPP_ACCESS_TOKEN` | **YES** | Token from Meta API Setup (or permanent System User token for live) |
| `WHATSAPP_APP_SECRET` | **YES** | Meta Dashboard → **App settings → Basic → App secret** |
| `WHATSAPP_VERIFY_TOKEN` | **YES** | Any strong random string you create (e.g. 32+ chars) |
| `ADMIN_WHATSAPP_NUMBERS` | No | Admin personal WhatsApp number, digits only with country code (e.g. `923001234567`; comma-separated for multiple admins) |
| `BRIDGE_SHARED_SECRET` | **YES** | Strong random string (shared only with your live website bridge later) |
| `ALLOWED_ORIGIN` | No | `https://milongaminghub.online` |
| `WHATSAPP_TEMPLATE_NAME` | No | `milon_player_alert` *(optional until you go live)* |
| `WHATSAPP_TEMPLATE_LANGUAGE` | No | `en_US` |

3. Deploy! Once deployed, open `https://<your-backend-domain>/api/health` in a browser and confirm:
   - `firebase.connected: true`
   - `whatsapp.configured: true`
   - `bridge.configured: true`

---

## Step 3: Connect Webhook in Meta Developer Dashboard

1. Open your Meta App **`MILON Gaming Hub Support`** → **Use cases → Connect on WhatsApp → Configuration** (Webhook).
2. Enter:
   - **Callback URL:** `https://<your-backend-domain>/api/whatsapp/webhook`
   - **Verify token:** Exact same value you placed in `WHATSAPP_VERIFY_TOKEN`
3. Click **Verify and save**.
4. Under **Webhook fields**, subscribe to **`messages`**.

---

## Step 4: Quick End-to-End Test (Free Test Number)

1. From your **Admin personal WhatsApp (Number 2)**, send **`Hi`** to the Meta Test Number (`+1 555-645-9346`).
   - You should receive: `"MILON Support alerts are ACTIVE (24-hour instant window refreshed)..."`
   - This opens the **24-hour window** in Firestore (`admins/{phone}.lastInboundAt`).
2. Send a test player message to your backend (via Postman, curl, or Hoppscotch):
   ```bash
   curl -X POST https://<your-backend-domain>/api/bridge/player-message \
     -H "Content-Type: application/json" \
     -H "x-bridge-secret: YOUR_BRIDGE_SHARED_SECRET" \
     -d '{"playerId":"test_player_001","playerName":"Test Player","text":"Salam, test message!","clientMessageId":"t1"}'
   ```
3. Your personal WhatsApp receives the player alert!
4. **Swipe-reply** to that message on WhatsApp with `Walaikum Salam, testing working!`
   - The bot adds a `✅` reaction to your reply.
5. Check replies (no admin phone number is ever returned!):
   ```bash
   curl -H "x-bridge-secret: YOUR_BRIDGE_SHARED_SECRET" \
     "https://<your-backend-domain>/api/bridge/replies?playerId=test_player_001"
   ```

---

## Going Live With Your Real Number 1 (After Testing)

1. In Meta Dashboard → **Basic setup → Step 2. Production setup**, add and verify your real **Number 1** (must not be logged into a personal WhatsApp app).
2. Create a **Permanent System User Token** (`whatsapp_business_messaging` + `whatsapp_business_management`) inside **Meta Business Settings → System Users**.
3. Create 1 Utility Template named **`milon_player_alert`** (for alerts outside the 24-hour window):
   - Body: `New message from {{1}}: {{2}}. Swipe-reply here to answer the player.`
4. Update `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN` in Vercel and redeploy.
5. Keep `firestore.rules` set to default-deny and add any additional admins to `ADMIN_WHATSAPP_NUMBERS` (or the `admins` Firestore collection).
