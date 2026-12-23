#!/bin/sh
# Runs a command with the server's secrets, read from this Mac's Keychain. See setup.sh.
read_secret() { security find-generic-password -s "$1" -w 2>/dev/null; }
SUPABASE_URL=$(read_secret syahi-supabase-url) &&
SUPABASE_SECRET_KEY=$(read_secret syahi-supabase-secret) &&
KEY_SECRET=$(read_secret syahi-key-secret) &&
LETTER_SECRET=$(read_secret syahi-letter-secret) || { echo 'Run "npm run setup" first. See server/README.md, step 2.'; exit 1; }
export SUPABASE_URL SUPABASE_SECRET_KEY KEY_SECRET LETTER_SECRET
CLOUDFLARE_INCLUDE_PROCESS_ENV=true exec "$@"
