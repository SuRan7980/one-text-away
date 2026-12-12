'use strict';
const { MemoryStore } = require('./memory');
const { chatCompletion } = require('./llm');
const { isOptOut } = require('./linq');

/**
 * Core brain, channel-agnostic: handleMessage(phone, text) -> { reply, profile, meta }
 * State mutations (name / preferences / to-dos) are deterministic regex intents,
 * so the full task completes even with no LLM key. When Nebius (or fallback)
 * is configured, the model phrases plans/recommendations using remembered context.
 */
const store = new MemoryStore();

function clean(s) { return s.replace(/[.!?]+$/, '').trim(); }
function addUnique(list, item) {
  if (!list.some(x => x.toLowerCase() === item.toLowerCase())) list.push(item);
}

function extractIntents(profile, text) {
  const actions = [];
  let m;
  if ((m = text.match(/\b(?:[Mm]y name is|I'?m|I am|[Cc]all me)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\b/))) {
    profile.name = m[1]; actions.push(`name=${m[1]}`);
  }
  if ((m = text.match(/\b(?:i (?:really )?(?:like|love|prefer|enjoy)|my favou?rite (?:is|thing is))\s+([^.,;]+)/i))) {
    const pref = clean(m[1]); addUnique(profile.preferences, pref); actions.push(`preference=${pref}`);
  }
  if ((m = text.match(/\bremember(?: that)?\s+(.+)/i))) {
    const note = clean(m[1]); addUnique(profile.notes, note); actions.push(`note=${note}`);
  }
  if ((m = text.match(/\b(?:remind me to|add (?:a )?(?:to-?do|task)(?: to)?|todo:?|i need to|don'?t let me forget to)\s+(.+)/i))) {
    const task = clean(m[1]);
    if (!profile.todos.some(t => t.text.toLowerCase() === task.toLowerCase() && !t.done)) {
      profile.todos.push({ text: task, done: false, addedAt: new Date().toISOString() });
    }
    actions.push(`todo=${task}`);
  }
  if ((m = text.match(/\b(?:done|finished|completed?)\s*[:\-]?\s*(.+)/i))) {
    const q = clean(m[1]).toLowerCase();
    const t = profile.todos.find(t => !t.done && t.text.toLowerCase().includes(q));
    if (t) { t.done = true; actions.push(`done=${t.text}`); }
  }
  return actions;
}

function memorySummary(p) {
  const bits = [];
  if (p.name) bits.push(`you're ${p.name}`);
  if (p.preferences.length) bits.push(`you like ${p.preferences.join(', ')}`);
  const open = p.todos.filter(t => !t.done);
  if (open.length) bits.push(`open to-dos: ${open.map(t => t.text).join('; ')}`);
  if (p.notes.length) bits.push(`notes: ${p.notes.join('; ')}`);
  return bits.join(' · ');
}

function ruleReply(profile, text, actions, isReturning) {
  const lower = text.toLowerCase();
  const name = profile.name ? `, ${profile.name}` : '';
  const open = profile.todos.filter(t => !t.done);

  if (/\b(what do you remember|do you remember me|what do you know about me)\b/.test(lower)) {
    const s = memorySummary(profile);
    return s ? `Of course${name} — I remember: ${s}. That memory survives restarts, so just text me anytime.`
             : `We just met, so I don't know you yet. Tell me your name and something you like, and I'll remember it next time — even after a restart.`;
  }
  if (/\b(list|show|what are|my)\b.*\b(to-?dos?|tasks?|reminders?|list)\b/.test(lower) || lower === 'list') {
    return open.length
      ? `Here's your list${name}:\n${open.map((t, i) => `${i + 1}. ${t.text}`).join('\n')}\nText "done <task>" to check one off.`
      : `Your list is clear${name} 🎉 Text "remind me to …" and I'll keep track.`;
  }
  if (actions.some(a => a.startsWith('todo='))) {
    const task = actions.find(a => a.startsWith('todo=')).slice(5);
    return `Done${name} ✅ Added "${task}" to your list (${open.length} open). I'll remember it — text "list" anytime to see everything.`;
  }
  if (actions.some(a => a.startsWith('done='))) {
    return `Nice work${name} 🎉 Checked off. ${open.length ? `${open.length} still open — text "list" to see them.` : 'Your list is now clear!'}`;
  }
  if (actions.length) {
    const s = memorySummary(profile);
    return `Got it${name} — saved to memory${s ? ` (${s})` : ''}. Now, what can I do for you? Try "remind me to …", "plan my Saturday", or "what do you remember?"`;
  }
  if (/\b(plan|itinerary|schedule|organize|organise)\b/.test(lower)) {
    const pref = profile.preferences.length ? ` I'll work in what you like (${profile.preferences.join(', ')}).` : '';
    const todoBit = open.length ? ` And I'll slot in your open to-dos: ${open.map(t => t.text).join('; ')}.` : '';
    return `Let's plan it${name}.${pref}${todoBit} Tell me the day, your budget, and who it's for — or just say "surprise me" and I'll draft a plan from what I remember about you.`;
  }
  if (/\b(recommend|suggest|idea|what should i)\b/.test(lower)) {
    return profile.preferences.length
      ? `Based on what I remember (you like ${profile.preferences.join(', ')}), start there${name} — want something cozy, adventurous, or productive? One word and I'll pick for you.`
      : `Happy to${name}! Tell me one thing you like (food, music, outdoors…) and I'll remember it and tailor every suggestion from now on.`;
  }
  if (/^(hi|hello|hey|yo|hola)\b/.test(lower) || isReturning) {
    if (isReturning && memorySummary(profile)) {
      return `Welcome back${name}! I remember: ${memorySummary(profile)}. What shall we get done today?`;
    }
    return `Hi${name}! I'm One Text Away — a personal helper you reach by text. I can keep your to-dos, plan things, and I remember you between conversations. Start with your name + something you like, or just text "remind me to buy milk".`;
  }
  return `On it${name}. I can track to-dos ("remind me to …" / "list"), plan things ("plan my weekend"), recommend based on what you like, and I remember you across chats. What would you like to get done?`;
}

async function handleMessage(phone, text) {
  const profile = await store.load(phone);
  const now = new Date().toISOString();
  const isReturning = Boolean(profile.firstSeen) && profile.turns > 0;
  if (!profile.firstSeen) profile.firstSeen = now;
  profile.lastSeen = now;
  profile.turns += 1;

  if (isOptOut(text)) {
    profile.optedOut = true;
    await store.save(profile);
    return { reply: null, profile, meta: { optedOut: true } }; // send nothing further
  }
  if (profile.optedOut && !/^(start|unstop|yes)$/i.test(text.trim())) {
    await store.save(profile);
    return { reply: null, profile, meta: { optedOut: true } };
  }
  profile.optedOut = false;

  const actions = extractIntents(profile, text);
  await store.save(profile); // memory written before replying — restart-safe

  let reply = ruleReply(profile, text, actions, isReturning);
  let meta = { actions, llm: null };

  // Nebius (primary) phrases open-ended asks; deterministic intents stay exact.
  const openEnded = /\b(plan|recommend|suggest|idea|help me|write|draft|explain|how|why|what should)\b/i.test(text)
    && !actions.some(a => a.startsWith('todo=') || a.startsWith('done='));
  if (openEnded) {
    const llm = await chatCompletion([
      { role: 'system', content: `You are "One Text Away", a warm personal helper reached by text message. Reply in <= 90 words, concrete and actionable, complete the task in this one reply where possible. What you remember about this user: ${memorySummary(profile) || 'nothing yet'}. Never claim you cannot remember across conversations.` },
      { role: 'user', content: text },
    ]);
    if (llm) { reply = llm.text; meta.llm = { provider: llm.provider, model: llm.model }; }
  }
  return { reply, profile, meta };
}

module.exports = { handleMessage, memorySummary, store };
