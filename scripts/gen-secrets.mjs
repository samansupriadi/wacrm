#!/usr/bin/env node
// ============================================================
// Generate this app's own secrets for .env.local.
//
//   node scripts/gen-secrets.mjs
//   # no Node on the server? use Docker:
//   docker run --rm -v "$PWD:/w" -w /w node:22-alpine node scripts/gen-secrets.mjs
//
// Prints ENCRYPTION_KEY, AUTOMATION_CRON_SECRET and
// META_WEBHOOK_VERIFY_TOKEN. The Supabase keys (ANON_KEY,
// SERVICE_ROLE_KEY) are NOT generated here: copy them from your
// Supabase project's .env, so both sides use the same JWT secret.
// Nothing is written to disk.
// ============================================================

import { randomBytes } from 'node:crypto';

// Alphanumeric only: safe in URLs, YAML and shell without quoting.
const alnum = (len) => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (const b of randomBytes(len)) out += chars[b % chars.length];
  return out;
};

console.log(`ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`);
console.log(`AUTOMATION_CRON_SECRET=${alnum(48)}`);
console.log(`META_WEBHOOK_VERIFY_TOKEN=${alnum(32)}`);
console.log('');
console.log('# Keep these secret. Changing ENCRYPTION_KEY later orphans saved WhatsApp tokens.');
