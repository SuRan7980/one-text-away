# One Text Away 📱

**Help is one text away.** A personal helper you reach by text message — no app,
no account, no password. Text one number; it keeps your to-dos, plans things,
recommends what you'll actually like, and **remembers you between
conversations, even after a restart**.

Built for **NERDCONF Merry Shipmas** (deadline 2026-12-20 15:59 CST):
- **Main challenge — Linq "One Text Away"**: an AI assistant reachable by
  iMessage/RCS/SMS via the Linq Partner API that completes a full task from a
  single text.
- **Power-Ups — not claimed**: Shelled AI and Nebius were evaluated but not
  integrated (account setup could not be completed during the build window).
  Memory and reasoning run on the built-in store and rule engine described
  below; the code keeps optional adapters behind env vars, off by default.

Scoring fit: Usefulness 30% (real tasks: to-dos, planning, recommendations) ·
Execution 25% (zero-dependency, tested, degrades gracefully with no keys) ·
Linq integration 20% (v3 send/reply, signed webhooks, opt-out compliance) ·
Creativity 15% (memory-first texting helper, cold-start friendly for judges) ·
Polish 10% (landing page + live simulator running the same brain).

## Architecture

```
Texter ──iMessage/RCS/SMS──▶ Linq ──POST /api/webhook (signed)──▶ handlers.webhook
                                                                      │
Browser simulator ──────────POST /api/chat───────────────────────▶ assistant.handleMessage
                                                                      │
                              ┌─ memory.js: local JSON store (optional Shelled adapter, off)
                              ├─ llm.js:    rule engine (optional LLM adapter, off)
                              └─ linq.js:   reply via POST /v3/chats/{chat_id}/messages
```

| File | Role |
|---|---|
| `public/index.html` | Landing page + phone simulator (same brain as texting) |
| `server.js` | Zero-dependency Node server (local / Render) |
| `api/*.js` | Vercel serverless equivalents (`chat`, `webhook`, `health`) |
| `src/assistant.js` | Channel-agnostic brain: deterministic intents + LLM phrasing |
| `src/memory.js` | Per-phone long-term memory: local JSON store (optional Shelled adapter, off) |
| `src/linq.js` | Linq v3 send/reply, webhook verify/parse, opt-out |
| `src/llm.js` | Optional OpenAI-compatible LLM adapter (off by default) |
| `test/smoke.js` | Smoke test incl. restart-memory proof |

Design choice: state mutations (name/preferences/to-dos) are deterministic, so a
full task completes from one text **even with no LLM key**; an optional LLM
adapter can enhance open-ended asks when configured, but the shipped demo
runs without it. Memory is saved *before* replying.

## Run locally (no keys needed)

```bash
node server.js          # http://localhost:3000 — landing + simulator
npm test                # smoke test: task flow, restart memory, webhook verify
```

Try: `Hi, I'm Alex and I love ramen` → `Remind me to book flights` →
restart the server → `What do you remember?`

## Environment

Copy `.env.example`; set values in the host dashboard. Never commit real keys.

| Var | Purpose |
|---|---|
| `PUBLIC_TEXT_NUMBER` | Number shown on the landing page (from Linq provisioning) |
| `LINQ_PARTNER_TOKEN` | Linq Partner API bearer token |
| `LINQ_WEBHOOK_SECRET` | `whsec_…` from webhook subscription (enables signature checks) |
| `SHELLED_API_KEY` / `SHELLED_API_BASE` | Optional Shelled adapter (unused in the submitted build) |
| `NEBIUS_API_KEY` / `NEBIUS_MODEL` / `NEBIUS_BASE_URL` | Optional Nebius adapter (unused in the submitted build) |
| `FALLBACK_LLM_*` | Optional OpenAI-compatible fallback |
| `MEMORY_FILE` | Local memory path override |

## Deploy free (pick one; Level 1 = public link today)

**Render (recommended — persistent process, memory file survives restarts
within an instance; note free-tier disk is ephemeral across redeploys, so
memory relies on the instance not restarting during review):**
1. Push this repo to GitHub → Render dashboard → New → Blueprint → select repo
   (`render.yaml` is included, free plan).
2. Fill the `sync: false` env vars in the dashboard.
3. Deploy → public URL `https://one-text-away.onrender.com` (check `/health`).

**Vercel (serverless; memory file in `/tmp` is ephemeral, so memory does
not persist across invocations):**
1. `vercel` CLI or dashboard import; framework preset "Other", no build command.
2. Set env vars; deploy. `public/` is served statically, `api/` as functions.

## Wire up Linq (once token + number exist)

```bash
# 1) Subscribe the webhook (pin payload version 2026-02-03)
curl -X POST https://api.linqapp.com/api/partner/v3/webhook-subscriptions \
  -H "Authorization: Bearer $LINQ_PARTNER_TOKEN" -H "Content-Type: application/json" \
  -d '{"target_url":"https://YOUR-DOMAIN/api/webhook?version=2026-02-03",
       "subscribed_events":["message.received","message.failed"]}'
# → save the returned signing secret as LINQ_WEBHOOK_SECRET, redeploy.

# 2) Smoke-send (Linq picks the line; no `from`)
curl -X POST https://api.linqapp.com/api/partner/v3/messages \
  -H "Authorization: Bearer $LINQ_PARTNER_TOKEN" -H "Content-Type: application/json" \
  -d '{"to":["+1YOURNUMBER"],"message":{"parts":[{"type":"text","value":"Hi from One Text Away"}]}}'
```

Verified against docs.linqapp.com on 2026-12-12: send/reply shapes, webhook
envelope (`event_type`, `event_id`, `data.chat.id`, `data.sender_handle.handle`,
`data.parts[]`), Standard Webhooks signing, opt-out keywords
(STOP/UNSUBSCRIBE/OPTOUT/CANCEL/END/QUIT → stop all outbound; handled),
at-least-once delivery (dedupe on `event_id`; handled).

## Not integrated: Shelled / Nebius

Both Power-Ups were evaluated during the build but not integrated — account
setup could not be completed in the build window, so no sponsor keys are
configured in the submitted build (`/health` shows `shelled: false`, no LLM
key). Optional adapters remain in `src/memory.js` / `src/llm.js` behind env
vars, off by default; the demo runs on the local store + rule engine.

## Demo script (60–90s video)

1. (0–10s) Landing page: "Help is one text away — no app, no account."
2. (10–30s) Text the number: *"Hi, I'm Alex and I love ramen. Remind me to
   book flights to Tokyo."* → reply confirms saved memory + to-do added.
3. (30–50s) *"Plan my Saturday"* → rule-engine plan that works in ramen +
   the open to-do.
4. (50–75s) Restart the server on camera (or show deploy restart), text
   *"What do you remember?"* → greeted by name, preference + to-do recalled.
   **This is the restart-memory proof (local store).**
5. (75–90s) *"List"* → *"done book flights"* → clear. End on the number +
   public link. Judges can text it cold during review.
