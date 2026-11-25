-- Fase 1: T008 (student_roster + student_roster_imports), T009 (rpc de importação),
-- T009b (handle_new_user) e T009c (student_profile_details).
-- spec.md §5, data-model.md, plan.md §5.

create extension if not exists citext with schema extensions;

------------------------------------------------------------------------------
-- T008. student_roster
------------------------------------------------------------------------------
create table public.student_roster (
  ra          text primary key check (btrim(ra) <> ''),
  full_name   text not null check (btrim(full_name) <> ''),
  cpf         text,
  rg          text,
  email1      extensions.citext not null,
  email2      extensions.citext,
  phone1      text,
  phone2      text,
  course      text,
  semester    text,
  -- RN-IMP-06: 1 RA = no máximo 1 conta.
  profile_id  uuid unique references public.profiles (id) on delete set null,
  imported_at timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index student_roster_email1_idx on public.student_roster (email1);
create index student_roster_email2_idx on public.student_roster (email2);
create index student_roster_course_idx on public.student_roster (course);

-- Agora que student_roster existe, profiles.ra vira FK (adiada na migração anterior).
-- on update cascade: correção manual de RA pelo admin não quebra o vínculo.
alter table public.profiles
  add constraint profiles_ra_fkey foreign key (ra)
  references public.student_roster (ra) on update cascade;

create table public.student_roster_imports (
  id              uuid primary key default gen_random_uuid(),
  imported_by     uuid not null references public.profiles (id),
  file_name       text not null,
  rows_created    integer not null default 0,
  rows_updated    integer not null default 0,
  rows_with_error integer not null default 0,
  error_details   jsonb,
  created_at      timestamptz not null default now()
);

alter table public.student_roster enable row level security;
alter table public.student_roster_imports enable row level security;

revoke all on public.student_roster, public.student_roster_imports from anon, authenticated;
-- Escrita só pela rpc import_student_roster (SECURITY DEFINER), nunca direto do cliente.
grant select on public.student_roster, public.student_roster_imports to authenticated;

create policy student_roster_select_admin on public.student_roster
  for select to authenticated
  using ((select public.current_app_role()) = 'admin');

-- Aluno lê só a própria linha, somente leitura.
create policy student_roster_select_own on public.student_roster
  for select to authenticated
  using (profile_id = (select auth.uid()));

-- Coordenador de Estágio lê alunos do seu curso, para conferência.
create policy student_roster_select_coordinator on public.student_roster
  for select to authenticated
  using (
    (select public.current_app_role()) = 'internship_coordinator'
    and course = (select p.course from public.profiles p where p.id = (select auth.uid()))
  );

create policy student_roster_imports_select_admin on public.student_roster_imports
  for select to authenticated
  using ((select public.current_app_role()) = 'admin');

------------------------------------------------------------------------------
-- T009. rpc import_student_roster — upsert por RA (RN-IMP-01..03)
--
-- p_rows: array JSON de objetos com as chaves
--   ra, full_name, cpf, rg, email1, email2, phone1, phone2, course, semester
--   e, opcionalmente, line (nº da linha na planilha, usado só no relatório de erros)
-- p_dry_run = true: só valida e conta (prévia para o admin confirmar, RN-IMP-03),
--   sem gravar nada.
-- Retorna {rows_created, rows_updated, rows_with_error, error_details, import_id}.
------------------------------------------------------------------------------
create function public.import_student_roster(
  p_file_name text,
  p_rows jsonb,
  p_dry_run boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       jsonb;
  v_idx       integer := 0;
  v_ra        text;
  v_name      text;
  v_email1    text;
  v_email2    text;
  v_errors    jsonb := '[]'::jsonb;
  v_msgs      text[];
  v_created   integer := 0;
  v_updated   integer := 0;
  v_import_id uuid;
  v_seen_ra   text[] := '{}';
  v_seen_mail text[] := '{}';
  v_email_re  constant text := '^[^@\s]+@[^@\s]+\.[^@\s]+$';
begin
  if (select public.current_app_role()) is distinct from 'admin' then
    raise exception 'Apenas o Administrador pode importar alunos.' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'p_rows deve ser um array JSON.' using errcode = '22023';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    v_idx    := v_idx + 1;
    v_msgs   := '{}';
    v_ra     := nullif(btrim(v_row ->> 'ra'), '');
    v_name   := nullif(btrim(v_row ->> 'full_name'), '');
    v_email1 := lower(nullif(btrim(v_row ->> 'email1'), ''));
    v_email2 := lower(nullif(btrim(v_row ->> 'email2'), ''));

    if v_ra is null then v_msgs := v_msgs || 'RA vazio'::text; end if;
    if v_name is null then v_msgs := v_msgs || 'Nome vazio'::text; end if;
    if v_email1 is null then
      v_msgs := v_msgs || 'Email1 vazio'::text;
    elsif v_email1 !~ v_email_re then
      v_msgs := v_msgs || 'Email1 inválido'::text;
    end if;
    if v_email2 is not null and v_email2 !~ v_email_re then
      v_msgs := v_msgs || 'Email2 inválido'::text;
    end if;
    if v_email2 is not null and v_email2 = v_email1 then
      v_email2 := null;
    end if;

    if v_ra is not null and v_ra = any (v_seen_ra) then
      v_msgs := v_msgs || 'RA repetido na planilha'::text;
    end if;
    if v_email1 = any (v_seen_mail) or v_email2 = any (v_seen_mail) then
      v_msgs := v_msgs || 'E-mail repetido em outro RA da planilha'::text;
    end if;

    -- E-mail já usado por outro RA na base: o vínculo de login ficaria ambíguo (RN-IMP-05).
    if v_ra is not null and exists (
      select 1 from public.student_roster r
      where r.ra <> v_ra
        and (lower(r.email1::text) in (v_email1, v_email2)
             or lower(r.email2::text) in (v_email1, v_email2))
    ) then
      v_msgs := v_msgs || 'E-mail já cadastrado para outro RA'::text;
    end if;

    if cardinality(v_msgs) > 0 then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', coalesce((v_row ->> 'line')::integer, v_idx), 'ra', v_ra, 'errors', to_jsonb(v_msgs)));
      continue;
    end if;

    v_seen_ra := v_seen_ra || v_ra;
    v_seen_mail := v_seen_mail || v_email1;
    if v_email2 is not null then v_seen_mail := v_seen_mail || v_email2; end if;

    if exists (select 1 from public.student_roster r where r.ra = v_ra) then
      v_updated := v_updated + 1;
    else
      v_created := v_created + 1;
    end if;

    if not p_dry_run then
      -- RN-IMP-02: profile_id/imported_at não são tocados no update.
      insert into public.student_roster
        (ra, full_name, cpf, rg, email1, email2, phone1, phone2, course, semester)
      values (
        v_ra, v_name,
        nullif(btrim(v_row ->> 'cpf'), ''),
        nullif(btrim(v_row ->> 'rg'), ''),
        v_email1, v_email2,
        nullif(btrim(v_row ->> 'phone1'), ''),
        nullif(btrim(v_row ->> 'phone2'), ''),
        nullif(btrim(v_row ->> 'course'), ''),
        nullif(btrim(v_row ->> 'semester'), '')
      )
      on conflict (ra) do update set
        full_name  = excluded.full_name,
        cpf        = excluded.cpf,
        rg         = excluded.rg,
        email1     = excluded.email1,
        email2     = excluded.email2,
        phone1     = excluded.phone1,
        phone2     = excluded.phone2,
        course     = excluded.course,
        semester   = excluded.semester,
        updated_at = now();
    end if;
  end loop;

  if not p_dry_run then
    insert into public.student_roster_imports
      (imported_by, file_name, rows_created, rows_updated, rows_with_error, error_details)
    values (
      auth.uid(), coalesce(nullif(btrim(p_file_name), ''), '(sem nome)'),
      v_created, v_updated, jsonb_array_length(v_errors),
      case when jsonb_array_length(v_errors) > 0 then v_errors end
    )
    returning id into v_import_id;
  end if;

  return jsonb_build_object(
    'rows_created', v_created,
    'rows_updated', v_updated,
    'rows_with_error', jsonb_array_length(v_errors),
    'error_details', v_errors,
    'import_id', v_import_id
  );
end;
$$;

revoke all on function public.import_student_roster(text, jsonb, boolean) from public, anon;
grant execute on function public.import_student_roster(text, jsonb, boolean) to authenticated;

------------------------------------------------------------------------------
-- T009b. handle_new_user — vincula conta nova ao RA (RN-IMP-04..06, plan.md §5.2)
--
-- Divergência consciente do plan.md (que cita só AFTER INSERT): o vínculo só é
-- feito quando o e-mail está CONFIRMADO. Sem isso, alguém poderia se cadastrar com
-- o e-mail de outro aluno e "tomar" o RA antes do dono confirmar. Por isso a
-- trigger roda em INSERT (projetos sem confirmação de e-mail) e em UPDATE de
-- email_confirmed_at (fluxo padrão com confirmação).
------------------------------------------------------------------------------
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ra text;
begin
  if new.email_confirmed_at is null or new.email is null then
    return new;
  end if;

  -- Já tem perfil (coordenador/admin semeado, ou vínculo anterior): nada a fazer.
  if exists (select 1 from public.profiles p where p.id = new.id) then
    return new;
  end if;

  select r.ra into v_ra
  from public.student_roster r
  -- operator(extensions.=): com search_path vazio, um "=" simples resolveria para
  -- text = text (sensível a maiúsculas), anulando o citext (RN-IMP-05).
  where (r.email1 operator(extensions.=) new.email::extensions.citext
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

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_new_user();

------------------------------------------------------------------------------
-- T009c. student_profile_details (RN-IMP-07)
------------------------------------------------------------------------------
create table public.student_profile_details (
  profile_id       uuid primary key references public.profiles (id) on delete cascade,
  address_street   text,
  address_district text,
  address_city     text,
  address_state    text check (address_state is null or address_state ~ '^[A-Z]{2}$'),
  address_zip      text check (address_zip is null or address_zip ~ '^\d{5}-?\d{3}$'),
  preferred_phone  text,
  preferred_email  text,
  updated_at       timestamptz not null default now()
);

alter table public.student_profile_details enable row level security;
revoke all on public.student_profile_details from anon, authenticated;
grant select, insert, update on public.student_profile_details to authenticated;

create policy student_profile_details_own on public.student_profile_details
  for all to authenticated
  using (profile_id = (select auth.uid()) and (select public.current_app_role()) = 'student')
  with check (profile_id = (select auth.uid()) and (select public.current_app_role()) = 'student');

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger student_profile_details_touch
  before update on public.student_profile_details
  for each row execute function public.touch_updated_at();
