'use strict';
/**
 * LLM reasoning. Primary: Nebius AI Cloud (Token Factory), OpenAI-compatible.
 * Verified 2026-12-12: base https://api.tokenfactory.nebius.com/v1
 * (older AI Studio base https://api.studio.nebius.com/v1 also seen in docs;
 * override with NEBIUS_BASE_URL). Fallback: any OpenAI-compatible provider via
 * FALLBACK_LLM_*. With no keys, returns null and the rule engine answers alone.
 */
const PROVIDERS = [
  {
    name: 'nebius',
    key: () => process.env.NEBIUS_API_KEY,
    base: () => (process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.nebius.com/v1').replace(/\/$/, ''),
    model: () => process.env.NEBIUS_MODEL || 'meta-llama/Llama-3.3-70B-Instruct',
  },
  {
    name: 'fallback',
    key: () => process.env.FALLBACK_LLM_API_KEY,
    base: () => (process.env.FALLBACK_LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    model: () => process.env.FALLBACK_LLM_MODEL || 'gpt-4o-mini',
  },
];

async function chatCompletion(messages) {
  for (const p of PROVIDERS) {
    const key = p.key();
    if (!key) continue;
    try {
      const res = await fetch(`${p.base()}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: p.model(), messages, temperature: 0.6, max_tokens: 320 }),
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) throw new Error(`${p.name} -> ${res.status}`);
      const json = await res.json();
      const text = json.choices?.[0]?.message?.content?.trim();
      if (text) return { text, provider: p.name, model: p.model() };
    } catch (e) {
      console.warn(`[llm] ${p.name} failed:`, e.message);
    }
  }
  return null;
}

function llmStatus() {
  return PROVIDERS.map(p => ({ provider: p.name, configured: Boolean(p.key()), model: p.key() ? p.model() : null }));
}

module.exports = { chatCompletion, llmStatus };
