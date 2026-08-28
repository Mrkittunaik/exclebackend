const express = require('express');
const { auth } = require('../middleware/auth');
const router = express.Router();

const MAX_PENDING = 12;

// All routes here proxy to req.user.sheetUrl (the Apps Script Web App URL)

async function requireSheet(req, res, next) {
  if (!req.user.sheetUrl) return res.status(400).json({ error: 'No sheet connected for this account' });
  next();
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

// Flush any queued offline entries to the sheet, in the order they were created.
// Stops at the first failure (keeps remaining entries queued) and only clears
// the queue once every pending entry has been successfully written.
async function flushPending(user) {
  if (!user.sheetUrl || !user.pendingEntries.length) return { flushed: 0, remaining: user.pendingEntries.length };

  const remaining = [];
  let flushed = 0;
  for (const entry of user.pendingEntries) {
    try {
      const r = await fetch(user.sheetUrl, {
        method: 'POST',
        body: JSON.stringify({ action: entry.action, ...entry.payload })
      });
      if (!r.ok) throw new Error('write failed');
      flushed++;
    } catch (err) {
      // stop flushing here, keep this entry and everything after it queued
      remaining.push(entry);
      remaining.push(...user.pendingEntries.slice(user.pendingEntries.indexOf(entry) + 1));
      break;
    }
  }

  user.pendingEntries = remaining;
  await user.save();
  return { flushed, remaining: remaining.length };
}

// GET /api/sheet/status -> real connectivity check + pending queue size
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
  if (connected && user.pendingEntries.length) {
    syncResult = await flushPending(user); // flushPending also saves
  } else {
    await user.save();
  }

  res.json({
    connected,
    hasSheet: true,
    pendingCount: user.pendingEntries.length,
    justSynced: syncResult.flushed
  });
});

// GET /api/sheet/headers -> pull the live header row from the sheet (for auto-import)
router.get('/headers', auth, requireSheet, async (req, res) => {
  try {
    const r = await fetch(req.user.sheetUrl + '?action=getHeaders');
    if (!r.ok) throw new Error('bad response');
    const data = await r.json();
    req.user.sheetConnected = true;
    req.user.sheetLastCheckedAt = new Date();
    await req.user.save();
    res.json(data); // expected shape: { headers: ['Name','Category','Price', ...] }
  } catch (err) {
    req.user.sheetConnected = false;
    req.user.sheetLastCheckedAt = new Date();
    await req.user.save();
    res.status(502).json({ error: 'Failed to reach Google Sheet' });
  }
});

// GET /api/sheet/read
router.get('/read', auth, requireSheet, async (req, res) => {
  try {
    const r = await fetch(req.user.sheetUrl + '?action=read');
    if (!r.ok) throw new Error('bad response');
    const data = await r.json();
    req.user.sheetConnected = true;
    req.user.sheetLastCheckedAt = new Date();
    // reconnect side-effect: flush anything queued while we were offline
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
// If the sheet is unreachable, the entry is queued in MongoDB (max 12) instead of
// being lost, and gets auto-flushed the next time the sheet is reachable.
router.post('/write', auth, requireSheet, async (req, res) => {
  const { action, ...payload } = req.body;
  try {
    const r = await fetch(req.user.sheetUrl, {
      method: 'POST',
      body: JSON.stringify(req.body)
    });
    if (!r.ok) throw new Error('bad response');
    const data = await r.json().catch(() => ({ ok: true }));
    req.user.sheetConnected = true;
    req.user.sheetLastCheckedAt = new Date();
    // sheet is reachable right now — also flush anything still queued from before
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

    req.user.pendingEntries.push({
      localId: req.body.localId || undefined,
      action: action || 'append',
      payload
    });
    await req.user.save();

    res.status(202).json({
      queued: true,
      pendingCount: req.user.pendingEntries.length,
      error: 'Sheet unreachable — entry saved temporarily and will sync automatically when it reconnects.'
    });
  }
});

// POST /api/sheet/sync -> manually trigger a flush of the pending queue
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
