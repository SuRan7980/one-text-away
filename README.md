# One Text Away 📱

**Help is one text away.** A personal helper you reach by text message — no app,
no account, no password. Text one number; it keeps your to-dos, plans things,
recommends what you'll actually like, and **remembers you between
conversations, even after a restart**.

Built for **NERDCONF Merry Shipmas** (deadline 2026-12-20 15:59 CST):
- **Main challenge — Linq "One Text Away"**: an AI assistant reachable by
  iMessage/RCS/SMS via the Linq Partner API that completes a full task from a
  single text.
- **Power-Up — Shelled AI**: long-term memory per phone number (name,
  preferences, to-dos, notes), written before every reply; demo proves recall
  after a restart.
- **Power-Up — Nebius**: open-ended reasoning/planning runs on Nebius AI Cloud
  inference (OpenAI-compatible), with a fallback provider via env.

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
                              ┌─ memory.js: Shelled (if configured) + local JSON write-through
                              ├─ llm.js:    Nebius Token Factory → fallback → rule engine
                              └─ linq.js:   reply via POST /v3/chats/{chat_id}/messages
```

| File | Role |
|---|---|
| `public/index.html` | Landing page + phone simulator (same brain as texting) |
| `server.js` | Zero-dependency Node server (local / Render) |
| `api/*.js` | Vercel serverless equivalents (`chat`, `webhook`, `health`) |
| `src/assistant.js` | Channel-agnostic brain: deterministic intents + LLM phrasing |
| `src/memory.js` | Per-phone long-term memory: Shelled adapter + durable local store |
| `src/linq.js` | Linq v3 send/reply, webhook verify/parse, opt-out |
| `src/llm.js` | Nebius primary, OpenAI-compatible fallback |
| `test/smoke.js` | Smoke test incl. restart-memory proof |

Design choice: state mutations (name/preferences/to-dos) are deterministic, so a
full task completes from one text **even with no LLM key**; Nebius enhances
open-ended asks (plan/recommend/write…). Memory is saved *before* replying.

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
| `SHELLED_API_KEY` / `SHELLED_API_BASE` | Shelled memory (see Unverified) |
| `NEBIUS_API_KEY` / `NEBIUS_MODEL` / `NEBIUS_BASE_URL` | Nebius inference |
| `FALLBACK_LLM_*` | Optional OpenAI-compatible fallback |
| `MEMORY_FILE` | Local memory path override |

## Deploy free (pick one; Level 1 = public link today)

**Render (recommended — persistent process, memory file survives restarts
within an instance; note free-tier disk is ephemeral across redeploys, so
Shelled is the durable store once configured):**
1. Push this repo to GitHub → Render dashboard → New → Blueprint → select repo
   (`render.yaml` is included, free plan).
2. Fill the `sync: false` env vars in the dashboard.
3. Deploy → public URL `https://one-text-away.onrender.com` (check `/health`).

**Vercel (serverless; memory file in `/tmp` is ephemeral — Shelled required
for durable memory):**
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

Nebius verified 2026-12-12: OpenAI-compatible, base
`https://api.tokenfactory.nebius.com/v1` (Token Factory; older AI Studio base
`https://api.studio.nebius.com/v1` — override via `NEBIUS_BASE_URL`), model IDs
like `meta-llama/Llama-3.3-70B-Instruct` — confirm the exact model is enabled
on the hackathon account.

## ⚠️ Unverified — Shelled API shape

Shelled AI (shelled.ai) is an agent-orchestration platform; **no public memory
REST API documentation could be found** (searched 2026-12-12). `src/memory.js`
therefore implements a *configurable adapter* (`GET/PUT {SHELLED_API_BASE}/v1/memories/{phone}`,
Bearer auth) that must be confirmed/adjusted against the hackathon-provided
Shelled docs or key before claiming the Power-Up. Until then the local store
carries the demo (restart-proof on a persistent host), and Shelled sync is
best-effort write-through that never breaks a reply. **Action: get Shelled
docs/key from organizers, adjust the two paths in `memory.js`, set env, verify
`/health` shows `shelled: true`, and re-run the restart demo.**

Also to confirm with organizers: Linq number provisioning + token, whether
judges text a shared number, and Nebius model availability/credits.

## Demo script (60–90s video)

1. (0–10s) Landing page: "Help is one text away — no app, no account."
2. (10–30s) Text the number: *"Hi, I'm Alex and I love ramen. Remind me to
   book flights to Tokyo."* → reply confirms saved memory + to-do added.
3. (30–50s) *"Plan my Saturday"* → Nebius-powered plan that works in ramen +
   the open to-do.
4. (50–75s) Restart the server on camera (or show deploy restart), text
   *"What do you remember?"* → greeted by name, preference + to-do recalled.
   **This is the Shelled memory proof.**
5. (75–90s) *"List"* → *"done book flights"* → clear. End on the number +
   public link. Judges can text it cold during review.
