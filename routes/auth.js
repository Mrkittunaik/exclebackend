const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const { auth, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();
const MAX_DEVICES = 5;
const TEST_KEY = 'TEST-1234'; // built-in demo key, always works — see README

function generateKey() {
  // Human-friendly random key, e.g. LEDG-8F3K-QZ9X-2MRT
  const part = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `LEDG-${part()}-${part()}-${part()}`;
}

function signToken(userId) {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '365d' });
}

function upsertDevice(user, deviceId, label, userAgent) {
  const existing = user.devices.find(d => d.deviceId === deviceId);
  if (existing) {
    existing.lastSeen = new Date();
    existing.userAgent = userAgent || existing.userAgent;
    if (label) existing.label = label;
    return { ok: true };
  }
  if (user.devices.length >= MAX_DEVICES) {
    return { ok: false, reason: 'DEVICE_LIMIT' };
  }
  user.devices.push({ deviceId, label: label || 'Unknown device', userAgent: userAgent || '', lastSeen: new Date() });
  return { ok: true };
}

// POST /api/auth/create  -> creates a brand new account.
// body: { key?: string, deviceId, label }  (key optional -> auto-generated if omitted)
router.post('/create', async (req, res) => {
  try {
    let { key, deviceId, label } = req.body;
    if (!deviceId) return res.status(400).json({ error: 'deviceId is required' });

    if (key) {
      key = String(key).trim();
      if (key.length < 4) return res.status(400).json({ error: 'Key must be at least 4 characters' });
      const existing = await User.findOne({ key });
      if (existing) return res.status(409).json({ error: 'That key is already taken. Choose another or log in instead.' });
    } else {
      // auto-generate, retry on unlikely collision
      let candidate, exists = true, tries = 0;
      while (exists && tries < 5) {
        candidate = generateKey();
        exists = await User.findOne({ key: candidate });
        tries++;
      }
      key = candidate;
    }

    const user = new User({ key });
    upsertDevice(user, deviceId, label, req.headers['user-agent']);
    await user.save();

    const token = signToken(user._id);
    res.json({ token, key: user.key, deviceCount: user.devices.length, maxDevices: MAX_DEVICES });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create account' });
  }
});

// POST /api/auth/login  -> logs into existing account with key
// body: { key, deviceId, label }
router.post('/login', async (req, res) => {
  try {
    const { key, deviceId, label } = req.body;
    if (!key || !deviceId) return res.status(400).json({ error: 'key and deviceId are required' });

    const trimmedKey = String(key).trim();
    let user = await User.findOne({ key: trimmedKey });

    // Auto-provision the built-in test account on first login attempt,
    // so TEST-1234 always works without needing a manual seed step.
    if (!user && trimmedKey === TEST_KEY) {
      user = new User({ key: TEST_KEY });
    }

    if (!user) return res.status(404).json({ error: 'No account found for that key' });

    const result = upsertDevice(user, deviceId, label, req.headers['user-agent']);
    if (!result.ok && result.reason === 'DEVICE_LIMIT') {
      return res.status(403).json({
        error: `This key is already signed in on ${MAX_DEVICES} devices. Log out one first.`,
        devices: user.devices.map(d => ({ deviceId: d.deviceId, label: d.label, lastSeen: d.lastSeen }))
      });
    }
    await user.save();

    const token = signToken(user._id);
    res.json({ token, key: user.key, deviceCount: user.devices.length, maxDevices: MAX_DEVICES });
  } catch (err) {
    res.status(500).json({ error: 'Failed to log in' });
  }
});

// GET /api/auth/devices -> list devices on this account
router.get('/devices', auth, async (req, res) => {
  res.json({
    devices: req.user.devices.map(d => ({
      deviceId: d.deviceId,
      label: d.label,
      lastSeen: d.lastSeen,
      isCurrent: d.deviceId === req.deviceId
    })),
    maxDevices: MAX_DEVICES
  });
});

// POST /api/auth/logout -> logs out the current device only
router.post('/logout', auth, async (req, res) => {
  req.user.devices = req.user.devices.filter(d => d.deviceId !== req.deviceId);
  await req.user.save();
  res.json({ ok: true });
});

// POST /api/auth/logout-device -> logs out a specific OTHER device by deviceId
router.post('/logout-device', auth, async (req, res) => {
  const { deviceId } = req.body;
  if (!deviceId) return res.status(400).json({ error: 'deviceId required' });
  req.user.devices = req.user.devices.filter(d => d.deviceId !== deviceId);
  await req.user.save();
  res.json({ ok: true, devices: req.user.devices });
});

module.exports = router;
