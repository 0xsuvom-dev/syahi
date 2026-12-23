#!/bin/sh
# Run once with: npm run setup. Saves the server's secrets in this Mac's Keychain, so they are never
# in a file, in Git or on the screen. Running it again never changes the two encryption secrets.
set -e
# Given to "security" as input, not as an argument, which other programs could see.
save() { printf 'add-generic-password -U -a syahi -s %s -w "%s"\n' "$1" "$2" | security -i; }

have() { security find-generic-password -s "$1" >/dev/null 2>&1; }
keep() { have "$1" && printf ' [Return keeps the one you have]' || true; }

printf 'Project URL (https://....supabase.co)%s: ' "$(keep syahi-supabase-url)"
read -r url
url=$(printf %s "$url" | tr -d '[:space:]' | sed 's:/*$::')
case $url in
  https://*.supabase.co) ;;
  '') have syahi-supabase-url || { echo 'Nothing was saved.'; exit 1; } ;;
  *) echo 'That is not a Supabase project URL. Nothing was saved.'; exit 1 ;;
esac

printf 'Secret key (starts with sb_secret_, nothing will show)%s: ' "$(keep syahi-supabase-secret)"
trap 'stty echo' EXIT INT
stty -echo
read -r key
stty echo
echo
key=$(printf %s "$key" | tr -d '[:space:]')
case $key in
  sb_secret_?*) ;;
  '') have syahi-supabase-secret || { echo 'Nothing was saved.'; exit 1; } ;;
  *) echo 'That is not a Supabase secret key. Nothing was saved.'; exit 1 ;;
esac

if [ -n "$url" ]; then save syahi-supabase-url "$url"; fi
if [ -n "$key" ]; then save syahi-supabase-secret "$key"; fi
for name in key letter; do
  if have "syahi-$name-secret"; then
    echo "Kept the $name secret you already have."
  else
    save "syahi-$name-secret" "$(openssl rand -base64 32)"
    echo "Made a new $name secret."
  fi
done
echo 'Saved in your Keychain. Next: npm run check:supabase'
