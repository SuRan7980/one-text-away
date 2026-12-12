'use strict';
const fs = require('fs');
const path = require('path');

/**
 * Long-term memory per phone number.
 *
 * Primary sponsor store: Shelled AI (SHELLED_API_KEY). NOTE: as of 2026-12-12
 * Shelled (shelled.ai) publishes no public memory REST API docs we could find,
 * so the HTTP shape below is a *configurable adapter* (base URL + paths via
 * env) that must be confirmed against the hackathon-provided Shelled docs/key
 * before claiming the Power-Up. See README "Unverified".
 *
 * A local JSON file store always runs underneath (write-through cache), so the
 * demo works with zero keys and survives process restarts locally / on Render.
 * On serverless (Vercel) the file lives in /tmp and is ephemeral — there,
 * Shelled (once configured) is the durable source of truth.
 */
function defaultFile() {
  if (process.env.MEMORY_FILE) return process.env.MEMORY_FILE;
  if (process.env.VERCEL) return '/tmp/one-text-away-memory.json';
  return path.join(__dirname, '..', 'data', 'memory.json');
}

function emptyProfile(phone) {
  return { phone, name: null, preferences: [], todos: [], notes: [], optedOut: false, firstSeen: null, lastSeen: null, turns: 0 };
}

class MemoryStore {
  constructor(file = defaultFile()) {
    this.file = file;
    this.shelledKey = process.env.SHELLED_API_KEY || '';
    this.shelledBase = (process.env.SHELLED_API_BASE || '').replace(/\/$/, '');
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = {}; }
  }

  get shelledEnabled() { return Boolean(this.shelledKey && this.shelledBase); }

  persist() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch (e) { console.warn('[memory] persist failed:', e.message); }
  }

  async shelled(method, pathname, body) {
    const res = await fetch(`${this.shelledBase}${pathname}`, {
      method,
      headers: { Authorization: `Bearer ${this.shelledKey}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`Shelled ${method} ${pathname} -> ${res.status}`);
    return res.json().catch(() => ({}));
  }

  /** Load profile: local first, then merge Shelled copy if configured. */
  async load(phone) {
    let profile = this.data[phone] || emptyProfile(phone);
    if (this.shelledEnabled) {
      try {
        const remote = await this.shelled('GET', `/v1/memories/${encodeURIComponent(phone)}`);
        const r = remote && (remote.profile || remote.data || remote);
        if (r && typeof r === 'object' && (r.name || r.preferences || r.todos)) {
          profile = { ...emptyProfile(phone), ...r, phone };
          this.data[phone] = profile; this.persist();
        }
      } catch (e) { console.warn('[memory] Shelled load failed, using local:', e.message); }
    }
    return profile;
  }

  async save(profile) {
    this.data[profile.phone] = profile;
    this.persist();
    if (this.shelledEnabled) {
      try {
        await this.shelled('PUT', `/v1/memories/${encodeURIComponent(profile.phone)}`, { profile });
      } catch (e) { console.warn('[memory] Shelled save failed (local copy kept):', e.message); }
    }
    return profile;
  }
}

module.exports = { MemoryStore, emptyProfile };
