'use strict';
/** Smoke test: full task in simulator mode + memory surviving a "restart"
 *  (fresh module registry, same memory file) + Linq webhook parse/verify. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

process.env.MEMORY_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ota-')), 'memory.json');
delete process.env.NEBIUS_API_KEY; delete process.env.FALLBACK_LLM_API_KEY;

function freshAssistant() {
  for (const k of Object.keys(require.cache)) if (k.includes('/src/')) delete require.cache[k];
  return require('../src/assistant');
}

(async () => {
  const phone = '+15551234567';
  let a = freshAssistant();
  let r = await a.handleMessage(phone, "Hi, I'm Alex and I love ramen");
  assert.match(r.reply, /Alex/); assert.deepStrictEqual(r.profile.preferences, ['ramen']);
  r = await a.handleMessage(phone, 'Remind me to book flights to Tokyo');
  assert.match(r.reply, /Added "book flights to Tokyo"/);
  r = await a.handleMessage(phone, 'list');
  assert.match(r.reply, /book flights to Tokyo/);

  // --- simulated restart: brand-new process state, same durable memory ---
  a = freshAssistant();
  r = await a.handleMessage(phone, 'What do you remember?');
  assert.match(r.reply, /Alex/); assert.match(r.reply, /ramen/); assert.match(r.reply, /book flights to Tokyo/);
  r = await a.handleMessage(phone, 'done book flights');
  assert.match(r.reply, /Checked off/);
  r = await a.handleMessage('+15559999999', 'hello');
  assert.doesNotMatch(r.reply, /Alex/); // per-number isolation

  // Linq webhook: parse message.received + Standard Webhooks signature
  const { parseInbound, verifyWebhook, isOptOut } = require('../src/linq');
  const payload = { event_type: 'message.received', event_id: 'e1', data: {
    chat: { id: 'chat-1', is_group: false }, id: 'm1', direction: 'inbound',
    sender_handle: { handle: phone, is_me: false },
    parts: [{ type: 'text', value: 'hello' }], service: 'iMessage' } };
  assert.deepStrictEqual(parseInbound(payload), { eventId: 'e1', from: phone, chatId: 'chat-1', text: 'hello', service: 'iMessage' });
  assert.ok(isOptOut('STOP') && isOptOut('opt out') && !isOptOut('stop by later'));

  const secretBytes = crypto.randomBytes(32);
  process.env.LINQ_WEBHOOK_SECRET = 'whsec_' + secretBytes.toString('base64');
  const raw = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac('sha256', secretBytes).update(`e1.${ts}.${raw}`).digest('base64');
  assert.ok(verifyWebhook(raw, { 'webhook-id': 'e1', 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` }).ok);
  assert.ok(!verifyWebhook(raw + 'x', { 'webhook-id': 'e1', 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` }).ok);

  console.log('smoke: ALL PASS (task flow, restart memory, isolation, webhook parse+verify, opt-out)');
})().catch(e => { console.error('smoke FAIL:', e); process.exit(1); });
