const mongoose = require('mongoose');

const DeviceSchema = new mongoose.Schema({
  deviceId: { type: String, required: true },
  label: { type: String, default: 'Unknown device' },
  lastSeen: { type: Date, default: Date.now },
  userAgent: { type: String, default: '' }
}, { _id: false });

const ColumnSchema = new mongoose.Schema({
  id: String,
  name: String,
  type: { type: String, enum: ['text', 'number', 'date', 'time', 'choice'] },
  options: [String]
}, { _id: false });

const UserSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true }, // the login key
  sheetName: { type: String, default: '' },
  sheetUrl: { type: String, default: '' },
  columns: { type: [ColumnSchema], default: [] },
  devices: { type: [DeviceSchema], default: [] }, // max 5 enforced in route
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('User', UserSchema);
