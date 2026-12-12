const { chat } = require('../src/handlers');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const r = await chat(req.body || {});
  res.status(r.status).json(r.json);
};
