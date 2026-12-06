-- T081. Gestão dos coordenadores pelo Administrador (spec §8, 2026-12-06).
--
-- Sem servidor e sem chave service_role no front, então nada aqui mexe em auth.users:
-- - Cadastro = CONVITE. O admin registra e-mail, nome e curso(s) em staff_invitations;
--   o professor cria a própria senha pelo "Primeiro acesso" e, ao confirmar o e-mail,
--   handle_new_user() cria o perfil de coordenador (mesmo caminho dos alunos).
-- - Redefinir senha: o front dispara o e-mail de recuperação do Auth (o admin nunca
--   conhece a senha de ninguém).
-- - Desativar em vez de excluir: profiles.active = false tira o papel em
--   current_app_role() e em is_course_coordinator_of(), mas o histórico
--   (review_events.actor_id, pareceres) continua apontando para a pessoa.
-- - Curso(s) por coordenador: coordinator_courses (N:N) substitui profiles.course.
--   Mais de um coordenador por curso é permitido (titular e substituto).

------------------------------------------------------------------------------
-- profiles.active
------------------------------------------------------------------------------
alter table public.profiles
  add column active boolean not null default true,
  add column deactivated_at timestamptz,
  add constraint profiles_deactivated_at_check check (active = (deactivated_at is null));

-- Perfil desativado fica sem papel: todas as policies que olham o papel negam acesso.
create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = auth.uid() and active
$$;

------------------------------------------------------------------------------
-- coordinator_courses
------------------------------------------------------------------------------
create table public.coordinator_courses (
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  course      text not null check (btrim(course) <> ''),
  assigned_at timestamptz not null default now(),
  assigned_by uuid references public.profiles (id),
  primary key (profile_id, course)
);

create index coordinator_courses_course_idx on public.coordinator_courses (course);

comment on table public.coordinator_courses is
  'Curso(s) sob responsabilidade de cada Coordenador de Estágio. Escrita só pelas rpc admin_*.';

insert into public.coordinator_courses (profile_id, course)
select id, course from public.profiles
where role = 'internship_coordinator' and course is not null and btrim(course) <> '';

alter table public.coordinator_courses enable row level security;
revoke all on public.coordinator_courses from anon, authenticated;
grant select on public.coordinator_courses to authenticated;

create policy coordinator_courses_select_own on public.coordinator_courses
  for select to authenticated
  using (profile_id = (select auth.uid()));

create policy coordinator_courses_select_admin on public.coordinator_courses
  for select to authenticated
  using ((select public.current_app_role()) = 'admin');

-- O usuário logado é coordenador ATIVO do curso informado.
create function public.coordinates_course(p_course text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    join public.coordinator_courses cc on cc.profile_id = me.id
    where me.id = auth.uid()
      and me.role = 'internship_coordinator'
      and me.active
      and cc.course = p_course
  )
$$;

revoke all on function public.coordinates_course(text) from public;
grant execute on function public.coordinates_course(text) to authenticated;

create or replace function public.is_course_coordinator_of(p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles st
    join public.student_roster r on r.ra = st.ra
    where st.id = p_student
      and public.coordinates_course(r.course)
  )
$$;

drop policy student_roster_select_coordinator on public.student_roster;
create policy student_roster_select_coordinator on public.student_roster
  for select to authenticated
  using ((select public.current_app_role()) = 'internship_coordinator' and public.coordinates_course(course));

drop policy student_photos_select_coordinator on storage.objects;
create policy student_photos_select_coordinator on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-photos'
    and (select public.current_app_role()) = 'internship_coordinator'
    and exists (
      select 1
      from public.student_roster r
      where r.ra = storage.objects.name
        and public.coordinates_course(r.course)
    )
  );

alter table public.profiles drop column course;

------------------------------------------------------------------------------
-- staff_invitations (convites pendentes) e admin_events (registro do admin)
------------------------------------------------------------------------------
create table public.staff_invitations (
  email      text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role       text not null default 'internship_coordinator' check (role = 'internship_coordinator'),
  full_name  text not null check (btrim(full_name) <> ''),
  courses    text[] not null check (cardinality(courses) > 0),
  invited_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

-- Sem acesso direto do cliente: o admin lê pelas rpc admin_*.
alter table public.staff_invitations enable row level security;
revoke all on public.staff_invitations from anon, authenticated;

create table public.admin_events (
  id             uuid primary key default gen_random_uuid(),
  actor_id       uuid references public.profiles (id),
  action         text not null check (action in (
                   'invite', 'invite_update', 'invite_cancel', 'linked',
                   'update', 'deactivate', 'reactivate', 'password_reset')),
  target_profile uuid references public.profiles (id),
  target_email   text,
  details        jsonb,
  created_at     timestamptz not null default now()
);

create index admin_events_created_idx on public.admin_events (created_at desc);

alter table public.admin_events enable row level security;
revoke all on public.admin_events from anon, authenticated;
grant select on public.admin_events to authenticated;

create policy admin_events_select_admin on public.admin_events
  for select to authenticated
  using ((select public.current_app_role()) = 'admin');

------------------------------------------------------------------------------
-- Conversões internas
------------------------------------------------------------------------------

-- Curso(s) normalizados: sem espaços nas pontas, sem vazios nem repetidos, e todos
-- existentes no cadastro importado (um curso digitado errado não daria acesso a nada).
create function public.admin_clean_courses(p_courses text[])
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_courses text[];
  v_unknown text;
begin
  select coalesce(array_agg(distinct c order by c), '{}') into v_courses
  from (select btrim(x) c from unnest(coalesce(p_courses, '{}')) x) s
  where c <> '';

  if cardinality(v_courses) = 0 then
    raise exception 'Escolha ao menos um curso.' using errcode = '22023';
  end if;

  select c into v_unknown from unnest(v_courses) c
  where not exists (select 1 from public.student_roster r where r.course = c)
  limit 1;
  if v_unknown is not null then
    raise exception 'Curso "%" não existe no cadastro de alunos importado.', v_unknown using errcode = '22023';
  end if;

  return v_courses;
end;
$$;

revoke all on function public.admin_clean_courses(text[]) from public, anon, authenticated;

create function public.admin_require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select public.current_app_role()) is distinct from 'admin' then
    raise exception 'Apenas o Administrador gerencia coordenadores.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.admin_require_admin() from public, anon, authenticated;

------------------------------------------------------------------------------
-- handle_new_user: convite de coordenador antes do vínculo de aluno
------------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ra  text;
  v_inv public.staff_invitations;
begin
  if new.email_confirmed_at is null or new.email is null then
    return new;
  end if;

  -- Já tem perfil (vínculo anterior): nada a fazer.
  if exists (select 1 from public.profiles p where p.id = new.id) then
    return new;
  end if;

  -- Convite do Administrador (T081): vira coordenador com o(s) curso(s) do convite.
  select * into v_inv from public.staff_invitations i where i.email = lower(new.email) for update;
  if found then
    insert into public.profiles (id, role, full_name) values (new.id, v_inv.role, v_inv.full_name);
    insert into public.coordinator_courses (profile_id, course, assigned_by)
      select new.id, c, v_inv.invited_by from unnest(v_inv.courses) c;
    delete from public.staff_invitations where email = v_inv.email;
    insert into public.admin_events (actor_id, action, target_profile, target_email)
      values (null, 'linked', new.id, v_inv.email);
    return new;
  end if;

  select r.ra into v_ra
  from public.student_roster r
  -- operator(extensions.=): com search_path vazio, um "=" simples resolveria para
  -- text = text (sensível a maiúsculas), anulando o citext (RN-IMP-05).
  where (r.email_institutional operator(extensions.=) new.email::extensions.citext
         or r.email1 operator(extensions.=) new.email::extensions.citext
         or r.email2 operator(extensions.=) new.email::extensions.citext)
    and r.profile_id is null
  limit 1
  for update;

  -- E-mail não encontrado (ou RA já vinculado a outra conta): sem perfil, sem acesso.
  -- O front mostra a orientação de procurar a secretaria (T009d).
  if v_ra is null then
    return new;
  end if;

  insert into public.profiles (id, role, ra) values (new.id, 'student', v_ra);
  update public.student_roster set profile_id = new.id where ra = v_ra;
  return new;
end;
$$;

------------------------------------------------------------------------------
-- rpc do Administrador
------------------------------------------------------------------------------

-- Cursos do cadastro importado, com nº de alunos (para escolher e para ver quem
-- está sem coordenador).
create function public.admin_list_courses()
returns table (course text, student_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.admin_require_admin();
  return query
    select r.course, count(*)::integer
    from public.student_roster r
    where r.course is not null and btrim(r.course) <> ''
    group by r.course
    order by r.course;
end;
$$;

-- Coordenadores (ativos e desativados) e convites pendentes.
-- status: 'active' | 'inactive' | 'invited'. signed_up: convidado que já criou a
-- conta mas ainda não confirmou o e-mail.
create function public.admin_list_coordinators()
returns table (
  profile_id      uuid,
  email           text,
  full_name       text,
  courses         text[],
  status          text,
  signed_up       boolean,
  last_sign_in_at timestamptz,
  since           timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.admin_require_admin();
  return query
    select p.id, lower(u.email), p.full_name,
           coalesce((select array_agg(cc.course order by cc.course)
                     from public.coordinator_courses cc where cc.profile_id = p.id), '{}'),
           case when p.active then 'active' else 'inactive' end,
           true, u.last_sign_in_at, coalesce(p.deactivated_at, p.created_at)
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.role = 'internship_coordinator'
    union all
    select null, i.email, i.full_name, i.courses, 'invited',
           exists (select 1 from auth.users u where lower(u.email) = i.email),
           null, i.created_at
    from public.staff_invitations i
    order by 3;
end;
$$;

-- Convida (ou atualiza o convite pendente). Se o e-mail já tem conta confirmada sem
-- perfil (ex.: tentou o primeiro acesso antes do convite), vincula na hora.
-- Retorna 'invited' | 'updated' | 'linked'.
create function public.admin_invite_coordinator(p_email text, p_full_name text, p_courses text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_name    text := btrim(coalesce(p_full_name, ''));
  v_courses text[];
  v_user    auth.users;
  v_role    text;
begin
  perform public.admin_require_admin();

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail inválido.' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'Informe o nome do coordenador.' using errcode = '22023';
  end if;
  v_courses := public.admin_clean_courses(p_courses);

  if exists (
    select 1 from public.student_roster r
    where lower(r.email1::text) = v_email or lower(r.email2::text) = v_email
       or lower(r.email_institutional::text) = v_email
  ) then
    raise exception 'Este e-mail pertence a um aluno no cadastro importado.' using errcode = '23505';
  end if;

  select * into v_user from auth.users u where lower(u.email) = v_email limit 1;
  if found then
    select p.role into v_role from public.profiles p where p.id = v_user.id;
    if v_role = 'internship_coordinator' then
      raise exception 'Este e-mail já é de um coordenador: edite o cadastro dele.' using errcode = '23505';
    elsif v_role is not null then
      raise exception 'Este e-mail já tem outro papel no sistema.' using errcode = '23505';
    elsif v_user.email_confirmed_at is not null then
      insert into public.profiles (id, role, full_name) values (v_user.id, 'internship_coordinator', v_name);
      insert into public.coordinator_courses (profile_id, course, assigned_by)
        select v_user.id, c, auth.uid() from unnest(v_courses) c;
      delete from public.staff_invitations where email = v_email;
      insert into public.admin_events (actor_id, action, target_profile, target_email, details)
        values (auth.uid(), 'linked', v_user.id, v_email, jsonb_build_object('full_name', v_name, 'courses', v_courses));
      return 'linked';
    end if;
  end if;

  if exists (select 1 from public.staff_invitations i where i.email = v_email) then
    update public.staff_invitations
       set full_name = v_name, courses = v_courses, invited_by = auth.uid()
     where email = v_email;
    insert into public.admin_events (actor_id, action, target_email, details)
      values (auth.uid(), 'invite_update', v_email, jsonb_build_object('full_name', v_name, 'courses', v_courses));
    return 'updated';
  end if;

  insert into public.staff_invitations (email, full_name, courses, invited_by)
    values (v_email, v_name, v_courses, auth.uid());
  insert into public.admin_events (actor_id, action, target_email, details)
    values (auth.uid(), 'invite', v_email, jsonb_build_object('full_name', v_name, 'courses', v_courses));
  return 'invited';
end;
$$;

create function public.admin_cancel_invitation(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  perform public.admin_require_admin();
  delete from public.staff_invitations where email = v_email;
  if not found then
    raise exception 'Convite não encontrado (talvez o coordenador já tenha feito o primeiro acesso).' using errcode = 'P0002';
  end if;
  insert into public.admin_events (actor_id, action, target_email)
    values (auth.uid(), 'invite_cancel', v_email);
end;
$$;

-- Nome e curso(s) de um coordenador já cadastrado.
create function public.admin_update_coordinator(p_profile uuid, p_full_name text, p_courses text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name    text := btrim(coalesce(p_full_name, ''));
  v_courses text[];
  v_before  text[];
begin
  perform public.admin_require_admin();
  if not exists (select 1 from public.profiles p where p.id = p_profile and p.role = 'internship_coordinator') then
    raise exception 'Coordenador não encontrado.' using errcode = 'P0002';
  end if;
  if v_name = '' then
    raise exception 'Informe o nome do coordenador.' using errcode = '22023';
  end if;
  v_courses := public.admin_clean_courses(p_courses);

  select coalesce(array_agg(course order by course), '{}') into v_before
  from public.coordinator_courses where profile_id = p_profile;

  update public.profiles set full_name = v_name where id = p_profile;
  delete from public.coordinator_courses where profile_id = p_profile and course <> all (v_courses);
  insert into public.coordinator_courses (profile_id, course, assigned_by)
    select p_profile, c, auth.uid() from unnest(v_courses) c
    on conflict do nothing;

  insert into public.admin_events (actor_id, action, target_profile, details)
    values (auth.uid(), 'update', p_profile,
            jsonb_build_object('full_name', v_name, 'courses_before', v_before, 'courses', v_courses));
end;
$$;

create function public.admin_set_coordinator_active(p_profile uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.admin_require_admin();
  if p_active is null then
    raise exception 'Situação inválida.' using errcode = '22023';
  end if;
  update public.profiles
     set active = p_active,
         deactivated_at = case when p_active then null else now() end
   where id = p_profile and role = 'internship_coordinator' and active is distinct from p_active;
  if not found then
    if not exists (select 1 from public.profiles p where p.id = p_profile and p.role = 'internship_coordinator') then
      raise exception 'Coordenador não encontrado.' using errcode = 'P0002';
    end if;
    return; -- já estava na situação pedida
  end if;
  insert into public.admin_events (actor_id, action, target_profile)
    values (auth.uid(), case when p_active then 'reactivate' else 'deactivate' end, p_profile);
end;
$$;

-- O e-mail de redefinição é enviado pelo front (Auth); aqui só valida e registra.
create function public.admin_log_password_reset(p_profile uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  perform public.admin_require_admin();
  select lower(u.email) into v_email
  from public.profiles p join auth.users u on u.id = p.id
  where p.id = p_profile and p.role = 'internship_coordinator' and p.active;
  if v_email is null then
    raise exception 'Coordenador ativo não encontrado.' using errcode = 'P0002';
  end if;
  insert into public.admin_events (actor_id, action, target_profile, target_email)
    values (auth.uid(), 'password_reset', p_profile, v_email);
  return v_email;
end;
$$;

revoke all on function public.admin_list_courses() from public, anon;
revoke all on function public.admin_list_coordinators() from public, anon;
revoke all on function public.admin_invite_coordinator(text, text, text[]) from public, anon;
revoke all on function public.admin_cancel_invitation(text) from public, anon;
revoke all on function public.admin_update_coordinator(uuid, text, text[]) from public, anon;
revoke all on function public.admin_set_coordinator_active(uuid, boolean) from public, anon;
revoke all on function public.admin_log_password_reset(uuid) from public, anon;
grant execute on function public.admin_list_courses() to authenticated;
grant execute on function public.admin_list_coordinators() to authenticated;
grant execute on function public.admin_invite_coordinator(text, text, text[]) to authenticated;
grant execute on function public.admin_cancel_invitation(text) to authenticated;
grant execute on function public.admin_update_coordinator(uuid, text, text[]) to authenticated;
grant execute on function public.admin_set_coordinator_active(uuid, boolean) to authenticated;
grant execute on function public.admin_log_password_reset(uuid) to authenticated;
