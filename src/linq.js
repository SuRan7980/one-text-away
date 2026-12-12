'use strict';
const crypto = require('crypto');
/**
 * Linq Partner API v3 — shapes verified against docs.linqapp.com 2026-12-12:
 *  Send:    POST https://api.linqapp.com/api/partner/v3/messages
 *           { to: ["+1..."], message: { parts: [{type:"text", value}] } }  (no `from`)
 *  Reply:   POST /api/partner/v3/chats/{chat_id}/messages  { parts: [...] }
 *  Webhook: envelope { event_type:"message.received", event_id, created_at,
 *           data:{ chat:{id,is_group,health_status}, id, direction:"inbound",
 *                  sender_handle:{handle:"+1...",is_me:false},
 *                  parts:[{type:"text",value}], service } }
 *  Signing: Standard Webhooks — webhook-id / webhook-timestamp /
 *           webhook-signature: v1,{base64 HMAC-SHA256 of "{id}.{ts}.{rawBody}"}
 *           with key = base64decode(secret minus "whsec_"). 5-min tolerance.
 *  Opt-out: STOP/UNSUBSCRIBE/OPTOUT/CANCEL/END/QUIT (whole message) must stop
 *           all outbound; Linq then rejects sends with 403 code 2024.
 */
const BASE = (process.env.LINQ_API_BASE || 'https://api.linqapp.com/api/partner/v3').replace(/\/$/, '');
const OPT_OUT = /^(STOP|UNSUBSCRIBE|OPTOUT|CANCEL|END|QUIT)$/;
const OPT_OUT_SPACED = /^opt[\s-]?out$/i;

function isOptOut(text) {
  const t = (text || '').trim();
  return OPT_OUT.test(t) || OPT_OUT_SPACED.test(t);
}

function verifyWebhook(rawBody, headers) {
  const secret = process.env.LINQ_WEBHOOK_SECRET;
  if (!secret) return { ok: true, skipped: true }; // simulator / pre-provisioning
  const id = headers['webhook-id'];
  const ts = headers['webhook-timestamp'];
  const sig = headers['webhook-signature'];
  if (!id || !ts || !sig) return { ok: false, reason: 'missing signature headers' };
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return { ok: false, reason: 'stale timestamp' };
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest();
  const ok = sig.split(' ').some(part => {
    if (!part.startsWith('v1,')) return false;
    const given = Buffer.from(part.slice(3), 'base64');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
  return { ok, reason: ok ? null : 'bad signature' };
}

/** Normalize a message.received payload (2026-02-03 and older shapes tolerated). */
function parseInbound(payload) {
  if (!payload || payload.event_type !== 'message.received') return null;
  const d = payload.data || {};
  const msg = d.message || d; // older payloads nest under data.message
  const parts = msg.parts || d.parts || [];
  const text = parts.filter(p => p.type === 'text').map(p => p.value).join('\n').trim();
  const from = msg.sender_handle?.handle || d.sender_handle?.handle || msg.from || d.from || null;
  const chatId = d.chat?.id || msg.chat_id || d.chat_id || null;
  if (!from || !text) return null;
  return { eventId: payload.event_id, from, chatId, text, service: msg.service || d.service || null };
}

async function sendText({ to, chatId, text }) {
  const token = process.env.LINQ_PARTNER_TOKEN;
  if (!token) { console.log(`[linq:simulated] -> ${to}: ${text}`); return { simulated: true }; }
  const url = chatId ? `${BASE}/chats/${chatId}/messages` : `${BASE}/messages`;
  const body = chatId
    ? { message: { parts: [{ type: 'text', value: text }] } }
    : { to: [to], message: { parts: [{ type: 'text', value: text }] } };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': require('crypto').randomUUID(),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Linq send -> ${res.status} ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

module.exports = { isOptOut, verifyWebhook, parseInbound, sendText };
