'use strict';
const { handleMessage } = require('./assistant');
const { verifyWebhook, parseInbound, sendText } = require('./linq');
const { llmStatus } = require('./llm');

const seenEvents = new Set(); // event_id dedupe (Linq retries up to 1h, at-least-once)

async function chat(body) {
  const phone = String(body.phone || '+15550000000');
  const message = String(body.message || '').trim();
  if (!message) return { status: 400, json: { error: 'message required' } };
  const { reply, profile, meta } = await handleMessage(phone, message);
  return { status: 200, json: { reply, memory: profile, meta } };
}

async function webhook(rawBody, headers) {
  const v = verifyWebhook(rawBody, headers);
  if (!v.ok) return { status: 401, json: { error: `signature: ${v.reason}` } };
  let payload;
  try { payload = JSON.parse(rawBody); } catch { return { status: 400, json: { error: 'invalid JSON' } }; }
  if (payload.event_id) {
    if (seenEvents.has(payload.event_id)) return { status: 200, json: { deduped: true } };
    seenEvents.add(payload.event_id);
    if (seenEvents.size > 5000) seenEvents.clear();
  }
  const inbound = parseInbound(payload);
  if (!inbound) return { status: 200, json: { ignored: payload.event_type || 'unknown' } };
  const { reply, meta } = await handleMessage(inbound.from, inbound.text);
  let sent = null;
  if (reply) {
    try {
      sent = await sendText({ to: inbound.from, chatId: inbound.chatId, text: reply });
    } catch (err) {
      console.error(`[webhook] chat reply failed: ${err.message}`);
      try {
        sent = await sendText({ to: inbound.from, chatId: null, text: reply });
      } catch (err2) {
        console.error(`[webhook] direct send failed: ${err2.message}`);
        sent = { error: err2.message };
      }
    }
  }
  return { status: 200, json: { ok: true, replied: Boolean(reply), meta, sent } };
}

function health() {
  return {
    status: 200,
    json: {
      ok: true, service: 'one-text-away', textNumber: process.env.PUBLIC_TEXT_NUMBER || null,
      linq: Boolean(process.env.LINQ_PARTNER_TOKEN),
      shelled: Boolean(process.env.SHELLED_API_KEY && process.env.SHELLED_API_BASE),
      llm: llmStatus(),
    },
  };
}

module.exports = { chat, webhook, health };
