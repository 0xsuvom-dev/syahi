-- Run in Supabase: SQL Editor, New query, paste, Run. Running it again only adds what is missing.
-- Only Syahi's server may touch these tables.

-- Each user's Groq key, encrypted.

create table if not exists public.groq_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  encrypted_key text not null,
  iv text not null,
  last4 text not null check (length(last4) = 4),
  connected_at timestamptz not null default now()
);

-- No policies are added to either table on purpose, so the public key and signed-in users can read nothing.
alter table public.groq_keys enable row level security;
revoke all on public.groq_keys from public, anon, authenticated;
grant select, insert, update, delete on public.groq_keys to service_role;

-- Each user's letters, compressed and encrypted. A letter deleted for ever keeps its row, without its
-- contents, so another device can't bring it back.
create table if not exists public.letters (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  version integer not null check (version > 0),
  encrypted_letter text check (length(encrypted_letter) < 400000),
  iv text,
  erased boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  check (erased = (encrypted_letter is null) and erased = (iv is null))
);

alter table public.letters enable row level security;
revoke all on public.letters from public, anon, authenticated;
grant select, insert, update, delete on public.letters to service_role;
