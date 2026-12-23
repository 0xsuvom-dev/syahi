#!/bin/sh
# Run once with: npm run setup. Saves the server's secrets in this Mac's Keychain, so they are never
# in a file, in Git or on the screen. Running it again replaces them, except the encryption secret.
set -e
# Given to "security" as input, not as an argument, which other programs could see.
save() { printf 'add-generic-password -U -a syahi -s %s -w "%s"\n' "$1" "$2" | security -i; }

printf 'Project URL (https://....supabase.co): '
read -r url
url=$(printf %s "$url" | tr -d '[:space:]' | sed 's:/*$::')
case $url in https://*.supabase.co) ;; *) echo 'That is not a Supabase project URL. Nothing was saved.'; exit 1 ;; esac

printf 'Secret key (starts with sb_secret_, nothing will show): '
trap 'stty echo' EXIT INT
stty -echo
read -r key
stty echo
echo
key=$(printf %s "$key" | tr -d '[:space:]')
case $key in sb_secret_?*) ;; *) echo 'That is not a Supabase secret key. Nothing was saved.'; exit 1 ;; esac

save syahi-supabase-url "$url"
save syahi-supabase-secret "$key"
if security find-generic-password -s syahi-key-secret >/dev/null 2>&1; then
  echo 'Kept the encryption secret you already have.'
else
  save syahi-key-secret "$(openssl rand -base64 32)"
  echo 'Made a new encryption secret.'
fi
echo 'Saved in your Keychain. Next: npm run check:supabase'
