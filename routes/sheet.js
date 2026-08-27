const express = require('express');
const { auth } = require('../middleware/auth');
const router = express.Router();

// All routes here proxy to req.user.sheetUrl (the Apps Script Web App URL)
// This keeps the Apps Script URL server-side only if you want, and lets every
// device just talk to YOUR backend instead of needing the raw sheet URL.

async function requireSheet(req, res, next) {
  if (!req.user.sheetUrl) return res.status(400).json({ error: 'No sheet connected for this account' });
  next();
}

// GET /api/sheet/read
router.get('/read', auth, requireSheet, async (req, res) => {
  try {
    const r = await fetch(req.user.sheetUrl + '?action=read');
    const data = await r.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'Failed to reach Google Sheet' });
  }
});

// POST /api/sheet/write  body: { action: 'append'|'update'|'delete'|'setHeaders', ... }
router.post('/write', auth, requireSheet, async (req, res) => {
  try {
    const r = await fetch(req.user.sheetUrl, {
      method: 'POST',
      body: JSON.stringify(req.body)
    });
    const data = await r.json().catch(() => ({ ok: true }));
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'Failed to reach Google Sheet' });
  }
});

module.exports = router;
