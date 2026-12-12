const { health } = require('../src/handlers');
module.exports = (req, res) => { const r = health(); res.status(r.status).json(r.json); };
