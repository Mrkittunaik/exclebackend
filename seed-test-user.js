// Creates (or resets) the built-in demo account with key TEST-1234.
// Run with: node seed-test-user.js
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');

const TEST_KEY = 'TEST-1234';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/ledger';

async function run() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');

  let user = await User.findOne({ key: TEST_KEY });
  if (user) {
    // reset devices so the demo key never hits the 5-device cap in testing
    user.devices = [];
    await user.save();
    console.log(`Test account already existed — devices cleared. Key: ${TEST_KEY}`);
  } else {
    user = new User({ key: TEST_KEY });
    await user.save();
    console.log(`Test account created. Key: ${TEST_KEY}`);
  }

  await mongoose.disconnect();
}

run().catch(err => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
