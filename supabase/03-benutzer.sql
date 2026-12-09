-- ------------------------------------------------------------------
-- Lern-App: Benutzerkonten und Rollen
-- Im Supabase-Dashboard unter "SQL Editor" einfügen und "Run" klicken.
-- Vorher in Authentication → Users DEINEN Account anlegen – wer beim
-- Ausführen dieses Skripts der einzige Benutzer ist, wird Admin.
-- ------------------------------------------------------------------

-- 1. Profile mit Rolle ('admin' oder 'nutzer') -------------------------
create table if not exists public.profile (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  rolle        text not null default 'nutzer' check (rolle in ('admin', 'nutzer')),
  erstellt_am  timestamptz not null default now()
);
alter table public.profile enable row level security;

-- Hilfsfunktion: Ist der angemeldete Benutzer Admin?
create or replace function public.ist_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profile where user_id = auth.uid() and rolle = 'admin');
$$;

drop policy if exists "Profil lesen" on public.profile;
create policy "Profil lesen" on public.profile
  for select to authenticated using (user_id = auth.uid() or public.ist_admin());
grant select on public.profile to authenticated;

-- Neue Benutzer bekommen automatisch ein Profil (Rolle 'nutzer').
create or replace function public.neues_profil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profile (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists bei_neuem_benutzer on auth.users;
create trigger bei_neuem_benutzer after insert on auth.users
  for each row execute function public.neues_profil();

-- Profile für bereits vorhandene Benutzer anlegen …
insert into public.profile (user_id) select id from auth.users on conflict do nothing;
-- … und dich (aktuell der einzige Benutzer) zum Admin machen.
update public.profile set rolle = 'admin'
  where (select count(*) from auth.users) = 1;


-- 2. Antworten gehören jetzt einem Benutzer ---------------------------
alter table public.antworten
  add column if not exists user_id uuid references auth.users(id) on delete cascade default auth.uid();

-- Bisherige Antworten deinem Konto zuordnen – aber nur von Geräten mit
-- mehr als 25 Antworten (dein Handy). Testgeräte mit wenigen Antworten
-- bleiben ohne Besitzer und zählen für niemanden.
update public.antworten a set user_id = (select user_id from public.profile where rolle = 'admin' limit 1)
  where a.user_id is null
    and a.geraet_id in (select geraet_id from public.antworten group by geraet_id having count(*) > 25);

drop policy if exists "App darf Antworten einfuegen" on public.antworten;
drop policy if exists "Eigene Antworten einfuegen" on public.antworten;
drop policy if exists "Eigene Antworten lesen" on public.antworten;
create policy "Eigene Antworten einfuegen" on public.antworten
  for insert to authenticated with check (user_id = auth.uid());
create policy "Eigene Antworten lesen" on public.antworten
  for select to authenticated using (user_id = auth.uid() or public.ist_admin());

revoke all on public.antworten from anon;
grant select, insert on public.antworten to authenticated;


-- 3. Feedback: schreiben nur der Admin ---------------------------------
alter table public.feedback
  add column if not exists user_id uuid references auth.users(id) on delete cascade default auth.uid();

drop policy if exists "App darf Feedback einfuegen" on public.feedback;
drop policy if exists "Admin schreibt Feedback" on public.feedback;
create policy "Admin schreibt Feedback" on public.feedback
  for insert to authenticated with check (public.ist_admin());
drop policy if exists "Admin liest Feedback" on public.feedback;
create policy "Admin liest Feedback" on public.feedback
  for select to authenticated using (public.ist_admin());
-- Lesen mit dem öffentlichen Key bleibt offen, damit Claude das Feedback weiterhin abrufen kann
-- (Policy "App darf Feedback lesen" aus 02-feedback.sql bleibt bestehen).
revoke insert on public.feedback from anon;
grant select, insert on public.feedback to authenticated;


-- 4. Kontrolle ----------------------------------------------------------
select
  (select count(*) from public.profile where rolle = 'admin')                     as admins,
  (select count(*) from public.antworten where user_id is not null)               as antworten_mit_besitzer,
  (select count(*) from public.antworten where user_id is null)                   as antworten_ohne_besitzer;
