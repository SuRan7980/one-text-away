const { webhook } = require('../src/handlers');
// Raw body required for Standard Webhooks signature verification.
module.exports.config = { api: { bodyParser: false } };
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const r = await webhook(raw, req.headers);
  res.status(r.status).json(r.json);
};
