# WhatsApp Booking System — design & plan

Goal: a customer books a cab end-to-end by chatting with the Shubh-Travel WhatsApp number
(+91 9870351963) — self-serve, including payment — with no staff needed. Anything the bot
can't handle is forwarded to the owner.

## Dependency (must be connected first)
Meta **WhatsApp Cloud API** on +91 9870351963: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`,
and a webhook **verify token** (`WHATSAPP_VERIFY_TOKEN`). Same onboarding as WhatsApp OTP.
Until then the engine is built but idle (like the OTP path today).

## Architecture
- **Webhook** `GET /api/whatsapp/webhook` — Meta verification (echo `hub.challenge` when
  `hub.verify_token` matches `WHATSAPP_VERIFY_TOKEN`).
- **Webhook** `POST /api/whatsapp/webhook` — receives incoming messages; verifies the
  `X-Hub-Signature-256` HMAC against the app secret; runs the conversation state machine.
- **Session store** — new table `wa_sessions(phone, state, data_json, updated_at)`; one row
  per customer phone; expires after ~30 min of inactivity.
- **Replies** — sent via the existing Meta send path (`notify.sendWhatsApp`), free-form
  session messages (allowed within 24h of the customer's last message).
- **Reuses** `geo.searchPlaces` (resolve pickup/drop text), `server/fareengine` (quote),
  the booking INSERT (create the booking), and the in-app payment page for payment.

## Conversation flow (v1: one-way / outstation / airport)
1. "hi" / any first message → welcome + menu: 1 One-way · 2 Outstation · 3 Airport · 4 Hourly · 0 Talk to us
2. Ask **name** (the WhatsApp profile name is used if given).
3. Ask **pickup** → `searchPlaces` → confirm the matched place (or list options).
4. Ask **drop** (skip for Hourly) → `searchPlaces`.
5. Ask **when** → parse "today/tomorrow 5pm", "15/12 09:00", etc.; re-ask if unclear.
6. Ask **passengers** (1–4).
7. **Quote** via the fare engine → show fare summary → ask **Confirm? yes/no**.
8. On **yes** → create the booking (status `payment_pending`, source `whatsapp`, phone is
   already verified by WhatsApp so no OTP) → reply with a **payment link**
   `https://www.shubh-travel.com/#/booking/<id>` (pay by Razorpay/UPI there) + owner alert.
9. "cancel" any time aborts; "menu" restarts; unrecognized → help + offer a call.

## Payment
Reuse the in-app payment on the booking page (Razorpay Checkout / UPI QR). The WhatsApp
reply carries the deep link to that page — no separate payment integration needed.

## Build increments
1. **Engine + webhook + session table + one-way/outstation/airport flow + booking + pay link.** Tests against a mock Meta webhook (drive a full conversation → assert a booking row is created and a pay link returned).
2. Hourly rental; interactive buttons/lists; richer date parsing; language (Hindi) replies.
3. Status replies ("where is my cab"), cancel/refund over WhatsApp, live-link push.

## Safety / guardrails
- Rate-limit per phone. Verify the Meta signature on every POST. Never create a booking
  without an explicit "yes". Fall back to a human (owner alert) on repeated confusion.
