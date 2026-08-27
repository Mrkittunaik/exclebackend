const jwt = require('jsonwebtoken');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret';

async function auth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'No token provided' });

    const payload = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(payload.userId);
    if (!user) return res.status(401).json({ error: 'User not found' });

    // confirm this device is still in the user's active device list
    const deviceId = req.headers['x-device-id'];
    if (!deviceId || !user.devices.some(d => d.deviceId === deviceId)) {
      return res.status(401).json({ error: 'Device not authorized. Please log in again.' });
    }

    req.user = user;
    req.deviceId = deviceId;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = { auth, JWT_SECRET };
