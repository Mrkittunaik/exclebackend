const express = require('express');
const { auth } = require('../middleware/auth');
const router = express.Router();

// GET /api/account -> current account's sheet + columns (used on load / sync)
router.get('/', auth, async (req, res) => {
  const u = req.user;
  res.json({
    key: u.key,
    sheetName: u.sheetName,
    sheetUrl: u.sheetUrl,
    columns: u.columns
  });
});

// PUT /api/account/sheet -> connect / update the Google Sheet for this account
// body: { sheetName, sheetUrl }
router.put('/sheet', auth, async (req, res) => {
  const { sheetName, sheetUrl } = req.body;
  if (!sheetName || !sheetUrl) return res.status(400).json({ error: 'sheetName and sheetUrl are required' });
  req.user.sheetName = sheetName;
  req.user.sheetUrl = sheetUrl;
  await req.user.save();
  res.json({ ok: true });
});

// DELETE /api/account/sheet -> disconnect sheet
router.delete('/sheet', auth, async (req, res) => {
  req.user.sheetName = '';
  req.user.sheetUrl = '';
  req.user.columns = [];
  await req.user.save();
  res.json({ ok: true });
});

// PUT /api/account/columns -> replace full column list (keeps all devices in sync)
// body: { columns: [{id,name,type,options}] }
router.put('/columns', auth, async (req, res) => {
  const { columns } = req.body;
  if (!Array.isArray(columns)) return res.status(400).json({ error: 'columns must be an array' });
  req.user.columns = columns;
  await req.user.save();
  res.json({ ok: true, columns: req.user.columns });
});

module.exports = router;
