-- T005 + T007: tabela profiles e RLS básica (data-model.md §profiles).
-- A FK profiles.ra → student_roster.ra e a trigger handle_new_user() entram na
-- Fase 1 (T008/T009b), quando student_roster existir.

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null check (role in ('student', 'internship_coordinator', 'admin')),
  ra         text unique,
  full_name  text,
  course     text,
  created_at timestamptz not null default now(),
  -- Só aluno tem RA; coordenador/admin nunca.
  constraint profiles_ra_only_for_students check ((role = 'student') = (ra is not null))
);

comment on table public.profiles is
  'Perfil de quem tem login (1:1 com auth.users). Dados pessoais do aluno ficam em student_roster, via ra.';

-- Papel do usuário logado. SECURITY DEFINER evita recursão de RLS ao ser usada
-- dentro das próprias policies de profiles (e das demais tabelas nas fases seguintes).
create function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = auth.uid()
$$;

revoke all on function public.current_app_role() from public;
grant execute on function public.current_app_role() to authenticated;

alter table public.profiles enable row level security;

-- Sem INSERT/DELETE pelo cliente: perfis de coordenador/admin são semeados
-- manualmente e os de aluno serão criados pela trigger handle_new_user() (T009b).
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
-- Edição restrita a colunas não sensíveis: role, ra e course não mudam pelo cliente.
grant update (full_name) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

-- Coordenador de Estágio lista perfis de alunos (filtro por curso entra com
-- student_roster na Fase 1).
create policy profiles_select_students_by_coordinator on public.profiles
  for select to authenticated
  using (role = 'student' and (select public.current_app_role()) = 'internship_coordinator');

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
