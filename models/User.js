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
  options: [String],
  color: { type: String, default: '#0FBE8F' } // hex color chosen by the user for this column's header/chip
}, { _id: false });

// Entries the user created while the Google Sheet was unreachable/disconnected.
// Kept in Mongo only until the sheet reconnects and they're flushed, max 12 at a time.
const PendingEntrySchema = new mongoose.Schema({
  localId: String, // client-generated id so the UI can reconcile after sync
  action: { type: String, enum: ['append', 'update', 'delete', 'setHeaders'], default: 'append' },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const UserSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true }, // the login key
  sheetName: { type: String, default: '' },
  sheetUrl: { type: String, default: '' },
  sheetConnected: { type: Boolean, default: false }, // last known reachability of the sheet
  sheetLastCheckedAt: { type: Date, default: null },
  columns: { type: [ColumnSchema], default: [] },
  pendingEntries: { type: [PendingEntrySchema], default: [] }, // max 12, enforced in route
  devices: { type: [DeviceSchema], default: [] }, // max 5 enforced in route
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('User', UserSchema);
