// scripts/dev-session.js
// DEV ONLY — mint a valid `session_token` cookie for a seeded user.
//
// Why this exists: the login/register APIs (routes/auth/auth.apis.js) are not
// implemented yet, so there is no way to obtain a session through the UI.
// The render pages still enforce `auth` + `roles`, so testers need a token.
//
// Usage:
//   node scripts/dev-session.js <email> [--token-only]
//   npm run session -- <email> [--token-only]
//
// Examples:
//   node scripts/dev-session.js mohamed@doctory.com
//   node scripts/dev-session.js dr.ahmed@doctory.com
//   node scripts/dev-session.js admin@doctory.com
//   TOKEN=$(npm run --silent session -- mohamed@doctory.com --token-only)
//
// Never use this in production.

const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const config = require('../config/env-config');
const { buildMongoUri } = require('../config/database');

async function main() {
  const tokenOnly = process.argv.includes('--token-only');
  const email = (process.argv[2] || '').trim().toLowerCase();

  if (!email) {
    console.error('Usage: node scripts/dev-session.js <email>');
    console.error('Example: node scripts/dev-session.js mohamed@doctory.com');
    process.exit(1);
  }

  await mongoose.connect(buildMongoUri(), {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 5,
  });

  const User = require('../models/User.entity.js');
  const user = await User.findOne({ email }).lean();

  if (!user) {
    console.error(`❌ No user found with email: ${email}`);
    console.error('   Run `npm run seed` first, or pass the email of an existing seeded user.');
    await mongoose.disconnect();
    process.exit(1);
  }

  if (user.status !== 'active') {
    console.warn(`⚠️  This account status is "${user.status}" (not active). Protected pages may reject it.`);
  }

  const token = jwt.sign(
    { user_id: user.user_id, role: user.role },
    config.auth.jwt.secret,
    { expiresIn: config.auth.jwt.expires_in }
  );

  if (tokenOnly) {
    console.log(token);
    await mongoose.disconnect();
    return;
  }

  console.log('');
  console.log('✅ Session token created');
  console.log(`   User:  ${user.name} <${user.email}>`);
  console.log(`   Role:  ${user.role}`);
  console.log(`   Expires in: ${config.auth.jwt.expires_in}`);
  console.log('');
  console.log('Cookie header (for curl / Postman):');
  console.log(`   Cookie: session_token=${token}`);
  console.log('');
  console.log('Browser DevTools → Application → Cookies → http://localhost:3000');
  console.log('   Name:  session_token');
  console.log('   Value: ' + token);
  console.log('');
  console.log('Or paste this in the browser console (same origin):');
  console.log(`   document.cookie = "session_token=${token}; path=/";`);
  console.log('');

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('❌ Failed:', err.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
