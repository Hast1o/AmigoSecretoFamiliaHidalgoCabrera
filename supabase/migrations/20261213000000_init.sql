-- Amigo Invisible: esquema inicial
create extension if not exists pgcrypto;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  price_text text not null,
  suggestions_count int not null check (suggestions_count between 1 and 10),
  exchange_date date,
  password_hash text not null,
  status text not null default 'open' check (status in ('open', 'drawn')),
  created_at timestamptz not null default now(),
  drawn_at timestamptz
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null,
  email text not null,
  ideas text[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index participants_event_email_idx on public.participants (event_id, lower(email));

create table public.assignments (
  event_id uuid not null references public.events(id) on delete cascade,
  giver_id uuid not null references public.participants(id) on delete cascade,
  receiver_id uuid not null references public.participants(id) on delete cascade,
  emailed_at timestamptz,
  email_error text,
  primary key (event_id, giver_id)
);

-- Nadie accede desde el navegador: RLS activado y sin políticas.
alter table public.events enable row level security;
alter table public.participants enable row level security;
alter table public.assignments enable row level security;
revoke all on public.events, public.participants, public.assignments from anon, authenticated;

-- Sorteo atómico: solo el primero que cambia el estado a 'drawn' inserta las parejas.
create or replace function public.perform_draw(p_event_id uuid, p_pairs jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update events set status = 'drawn', drawn_at = now()
   where id = p_event_id and status = 'open';
  if not found then
    return false;
  end if;
  insert into assignments (event_id, giver_id, receiver_id)
  select p_event_id, r.giver_id, r.receiver_id
    from jsonb_to_recordset(p_pairs) as r(giver_id uuid, receiver_id uuid);
  return true;
end;
$$;
revoke execute on function public.perform_draw(uuid, jsonb) from public, anon, authenticated;
