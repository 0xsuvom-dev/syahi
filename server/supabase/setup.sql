-- Run once in Supabase: SQL Editor, New query, paste, Run. Running it again changes nothing.
-- Holds each user's Groq key in encrypted form. Only Syahi's server may touch it.

create table if not exists public.groq_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  encrypted_key text not null,
  iv text not null,
  last4 text not null check (length(last4) = 4),
  connected_at timestamptz not null default now()
);

-- No policies are added on purpose, so the public key and signed-in users can read nothing.
alter table public.groq_keys enable row level security;
revoke all on public.groq_keys from public, anon, authenticated;
grant select, insert, update, delete on public.groq_keys to service_role;
