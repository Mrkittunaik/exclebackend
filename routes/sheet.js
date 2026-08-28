const express = require('express');
const { auth } = require('../middleware/auth');
const router = express.Router();

const MAX_PENDING = 12;

async function requireSheet(req, res, next) {
  if (!req.user.sheetUrl) return res.status(400).json({ error: 'No sheet connected for this account' });
  next();
}

// Append the active tab name to a GET url, if one is set.
function withTab(url, tab) {
  return tab ? url + (url.includes('?') ? '&' : '?') + 'tab=' + encodeURIComponent(tab) : url;
}

async function pingSheet(sheetUrl) {
  try {
    const r = await fetch(sheetUrl + '?action=ping', { method: 'GET' });
    if (!r.ok) return false;
    const data = await r.json().catch(() => null);
    return !!data;
  } catch (err) {
    return false;
  }
}

async function flushPending(user) {
  if (!user.sheetUrl || !user.pendingEntries.length) return { flushed: 0, remaining: user.pendingEntries.length };
  const remaining = [];
  let flushed = 0;
  for (const entry of user.pendingEntries) {
    try {
      const r = await fetch(user.sheetUrl, {
        method: 'POST',
        body: JSON.stringify({ tab: user.activeSheetTab, action: entry.action, ...entry.payload })
      });
      if (!r.ok) throw new Error('write failed');
      flushed++;
    } catch (err) {
      remaining.push(entry);
      remaining.push(...user.pendingEntries.slice(user.pendingEntries.indexOf(entry) + 1));
      break;
    }
  }
  user.pendingEntries = remaining;
  await user.save();
  return { flushed, remaining: remaining.length };
}

// GET /api/sheet/status
router.get('/status', auth, async (req, res) => {
  const user = req.user;
  if (!user.sheetUrl) {
    user.sheetConnected = false;
    user.sheetLastCheckedAt = new Date();
    await user.save();
    return res.json({ connected: false, hasSheet: false, pendingCount: user.pendingEntries.length });
  }
  const connected = await pingSheet(user.sheetUrl);
  user.sheetConnected = connected;
  user.sheetLastCheckedAt = new Date();
  let syncResult = { flushed: 0, remaining: user.pendingEntries.length };
  if (connected && user.pendingEntries.length) syncResult = await flushPending(user);
  else await user.save();
  res.json({ connected, hasSheet: true, pendingCount: user.pendingEntries.length, justSynced: syncResult.flushed });
});

// GET /api/sheet/headers -> live header row of the active tab
router.get('/headers', auth, requireSheet, async (req, res) => {
  try {
    const r = await fetch(withTab(req.user.sheetUrl + '?action=getHeaders', req.user.activeSheetTab));
    if (!r.ok) throw new Error('bad response');
    const data = await r.json();
    req.user.sheetConnected = true;
    req.user.sheetLastCheckedAt = new Date();
    await req.user.save();
    res.json(data);
  } catch (err) {
    req.user.sheetConnected = false;
    req.user.sheetLastCheckedAt = new Date();
    await req.user.save();
    res.status(502).json({ error: 'Failed to reach Google Sheet' });
  }
});

// GET /api/sheet/tabs -> list every tab/sheet name in the spreadsheet
router.get('/tabs', auth, requireSheet, async (req, res) => {
  try {
    const r = await fetch(req.user.sheetUrl + '?action=listTabs');
    if (!r.ok) throw new Error('bad response');
    const data = await r.json(); // { tabs: ['Sheet1','Sheet2',...] }
    res.json({ ...data, activeTab: req.user.activeSheetTab || (data.tabs && data.tabs[0]) || '' });
  } catch (err) {
    res.status(502).json({ error: 'Failed to reach Google Sheet' });
  }
});

// POST /api/sheet/tabs  body: { name } -> create a new tab in the spreadsheet
router.post('/tabs', auth, requireSheet, async (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Sheet name is required' });
  try {
    const r = await fetch(req.user.sheetUrl, {
      method: 'POST',
      body: JSON.stringify({ action: 'createTab', name: name.trim() })
    });
    if (!r.ok) throw new Error('bad response');
    const data = await r.json();
    if (data.error) return res.status(400).json(data);
    req.user.activeSheetTab = name.trim();
    await req.user.save();
    res.json({ ok: true, tab: name.trim() });
  } catch (err) {
    res.status(502).json({ error: 'Failed to create sheet tab' });
  }
});

// PUT /api/sheet/tabs/active  body: { name } -> switch which tab reads/writes target
router.put('/tabs/active', auth, requireSheet, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Sheet name is required' });
  req.user.activeSheetTab = name;
  await req.user.save();
  res.json({ ok: true, activeTab: name });
});

// GET /api/sheet/read
router.get('/read', auth, requireSheet, async (req, res) => {
  try {
    const r = await fetch(withTab(req.user.sheetUrl + '?action=read', req.user.activeSheetTab));
    if (!r.ok) throw new Error('bad response');
    const data = await r.json();
    req.user.sheetConnected = true;
    req.user.sheetLastCheckedAt = new Date();
    const syncResult = await flushPending(req.user);
    res.json({ ...data, pendingCount: req.user.pendingEntries.length, justSynced: syncResult.flushed });
  } catch (err) {
    req.user.sheetConnected = false;
    req.user.sheetLastCheckedAt = new Date();
    await req.user.save();
    res.status(502).json({ error: 'Failed to reach Google Sheet', pendingCount: req.user.pendingEntries.length });
  }
});

// POST /api/sheet/write  body: { action: 'append'|'update'|'delete'|'setHeaders', ... }
router.post('/write', auth, requireSheet, async (req, res) => {
  const { action, ...payload } = req.body;
  try {
    const r = await fetch(req.user.sheetUrl, {
      method: 'POST',
      body: JSON.stringify({ tab: req.user.activeSheetTab, ...req.body })
    });
    if (!r.ok) throw new Error('bad response');
    const data = await r.json().catch(() => ({ ok: true }));
    req.user.sheetConnected = true;
    req.user.sheetLastCheckedAt = new Date();
    const syncResult = await flushPending(req.user);
    res.json({ ...data, queued: false, pendingCount: req.user.pendingEntries.length, justSynced: syncResult.flushed });
  } catch (err) {
    req.user.sheetConnected = false;
    req.user.sheetLastCheckedAt = new Date();
    if (req.user.pendingEntries.length >= MAX_PENDING) {
      await req.user.save();
      return res.status(507).json({
        error: `Sheet is disconnected and the offline queue is full (max ${MAX_PENDING}). Reconnect the sheet before adding more.`,
        pendingCount: req.user.pendingEntries.length
      });
    }
    req.user.pendingEntries.push({ localId: req.body.localId || undefined, action: action || 'append', payload });
    await req.user.save();
    res.status(202).json({
      queued: true,
      pendingCount: req.user.pendingEntries.length,
      error: 'Sheet unreachable — entry saved temporarily and will sync automatically when it reconnects.'
    });
  }
});

// POST /api/sheet/format  body: { columns: [{ name, color, bold }] }
// Pushes each column's color + bold style onto the FULL column (header + all data cells)
// of the live sheet — this is what makes the webapp's color/style picker actually
// change how the Google Sheet looks, not just the app's own UI.
router.post('/format', auth, requireSheet, async (req, res) => {
  const { columns } = req.body;
  if (!Array.isArray(columns) || !columns.length) return res.status(400).json({ error: 'columns array required' });
  try {
    const r = await fetch(req.user.sheetUrl, {
      method: 'POST',
      body: JSON.stringify({ tab: req.user.activeSheetTab, action: 'formatColumns', columns })
    });
    if (!r.ok) throw new Error('bad response');
    const data = await r.json().catch(() => ({ ok: true }));
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'Failed to apply formatting to the sheet' });
  }
});

// POST /api/sheet/sync
router.post('/sync', auth, requireSheet, async (req, res) => {
  const connected = await pingSheet(req.user.sheetUrl);
  req.user.sheetConnected = connected;
  req.user.sheetLastCheckedAt = new Date();
  if (!connected) {
    await req.user.save();
    return res.status(502).json({ error: 'Sheet still unreachable', connected: false, pendingCount: req.user.pendingEntries.length });
  }
  const syncResult = await flushPending(req.user);
  res.json({ connected: true, justSynced: syncResult.flushed, pendingCount: req.user.pendingEntries.length });
});

module.exports = router;
