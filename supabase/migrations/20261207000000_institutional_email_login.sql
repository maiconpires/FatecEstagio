-- Login do aluno só pelo e-mail institucional (spec §8, 2026-12-07).
--
-- Decisão do solicitante, para forçar o uso do e-mail institucional (CPS): só ele
-- vincula a conta ao RA no primeiro acesso. Email1/Email2 continuam importados, mas
-- são apenas contato (coordenador, documentos).
-- - import_student_roster: e-mail institucional obrigatório e único (na planilha e na
--   base); e-mails pessoais deixam de precisar ser únicos.
-- - handle_new_user: convite de coordenador primeiro; depois só email_institutional.
-- - Índice único em student_roster.email_institutional (citext: sem diferenciar
--   maiúsculas), garantia final contra dois RAs com o mesmo e-mail de login.

drop index if exists public.student_roster_email_inst_idx;
create unique index student_roster_email_inst_key on public.student_roster (email_institutional);

------------------------------------------------------------------------------
-- import_student_roster (mesma assinatura: grants mantidos pelo "or replace")
------------------------------------------------------------------------------
create or replace function public.import_student_roster(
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
  v_inst      text;
  v_email1    text;
  v_email2    text;
  v_birth_txt text;
  v_birth     date;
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
    v_inst   := lower(nullif(btrim(v_row ->> 'email_institutional'), ''));
    v_email1 := lower(nullif(btrim(v_row ->> 'email1'), ''));
    v_email2 := lower(nullif(btrim(v_row ->> 'email2'), ''));
    v_birth_txt := nullif(btrim(v_row ->> 'birth_date'), '');
    v_birth  := null;

    if v_ra is null then v_msgs := v_msgs || 'RA vazio'::text; end if;
    if v_name is null then v_msgs := v_msgs || 'Nome vazio'::text; end if;
    if v_inst is not null and v_inst !~ v_email_re then
      v_msgs := v_msgs || 'Email Institucional inválido'::text;
    end if;
    if v_email1 is not null and v_email1 !~ v_email_re then
      v_msgs := v_msgs || 'Email1 inválido'::text;
    end if;
    if v_email2 is not null and v_email2 !~ v_email_re then
      v_msgs := v_msgs || 'Email2 inválido'::text;
    end if;
    -- O mesmo endereço em duas colunas da linha conta uma vez só.
    if v_email1 = v_inst then v_email1 := null; end if;
    if v_email2 = v_inst or v_email2 = v_email1 then v_email2 := null; end if;
    -- O institucional é o e-mail de login (RN-IMP-04): obrigatório e único.
    if v_inst is null then
      v_msgs := v_msgs || 'Sem e-mail institucional'::text;
    end if;

    if v_birth_txt is not null then
      if v_birth_txt !~ '^\d{4}-\d{2}-\d{2}$' then
        v_msgs := v_msgs || 'Nascimento inválido'::text;
      else
        begin
          v_birth := v_birth_txt::date;
        exception when others then
          v_msgs := v_msgs || 'Nascimento inválido'::text;
        end;
      end if;
    end if;

    if v_ra is not null and v_ra = any (v_seen_ra) then
      v_msgs := v_msgs || 'RA repetido na planilha'::text;
    end if;
    -- Só o institucional precisa ser único: é ele que vincula a conta ao RA. E-mails
    -- pessoais são só contato e podem se repetir (ex.: e-mail de um parente).
    if v_inst = any (v_seen_mail) then
      v_msgs := v_msgs || 'E-mail institucional repetido em outro RA da planilha'::text;
    end if;

    if v_ra is not null and v_inst is not null and exists (
      select 1 from public.student_roster r
      where r.ra <> v_ra and lower(r.email_institutional::text) = v_inst
    ) then
      v_msgs := v_msgs || 'E-mail institucional já cadastrado para outro RA'::text;
    end if;

    if cardinality(v_msgs) > 0 then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', coalesce((v_row ->> 'line')::integer, v_idx), 'ra', v_ra, 'errors', to_jsonb(v_msgs)));
      continue;
    end if;

    v_seen_ra := v_seen_ra || v_ra;
    v_seen_mail := v_seen_mail || v_inst;

    if exists (select 1 from public.student_roster r where r.ra = v_ra) then
      v_updated := v_updated + 1;
    else
      v_created := v_created + 1;
    end if;

    if not p_dry_run then
      -- RN-IMP-02: profile_id/imported_at não são tocados no update.
      insert into public.student_roster
        (ra, full_name, social_name, cpf, rg, birth_date, nationality, birthplace, sex,
         email_institutional, email1, email2, phone1, phone2, course, semester)
      values (
        v_ra, v_name,
        nullif(btrim(v_row ->> 'social_name'), ''),
        nullif(btrim(v_row ->> 'cpf'), ''),
        nullif(btrim(v_row ->> 'rg'), ''),
        v_birth,
        nullif(btrim(v_row ->> 'nationality'), ''),
        nullif(btrim(v_row ->> 'birthplace'), ''),
        nullif(btrim(v_row ->> 'sex'), ''),
        v_inst, v_email1, v_email2,
        nullif(btrim(v_row ->> 'phone1'), ''),
        nullif(btrim(v_row ->> 'phone2'), ''),
        nullif(btrim(v_row ->> 'course'), ''),
        nullif(btrim(v_row ->> 'semester'), '')
      )
      on conflict (ra) do update set
        full_name           = excluded.full_name,
        social_name         = excluded.social_name,
        cpf                 = excluded.cpf,
        rg                  = excluded.rg,
        birth_date          = excluded.birth_date,
        nationality         = excluded.nationality,
        birthplace          = excluded.birthplace,
        sex                 = excluded.sex,
        email_institutional = excluded.email_institutional,
        email1              = excluded.email1,
        email2              = excluded.email2,
        phone1              = excluded.phone1,
        phone2              = excluded.phone2,
        course              = excluded.course,
        semester            = excluded.semester,
        updated_at          = now();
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

------------------------------------------------------------------------------
-- handle_new_user: só o e-mail institucional vincula aluno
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
  -- Só o e-mail institucional vincula (spec §8, 2026-12-07); pessoais não.
  where r.email_institutional operator(extensions.=) new.email::extensions.citext
    and r.profile_id is null
  limit 1
  for update;

  -- E-mail não encontrado (ou RA já vinculado a outra conta): sem perfil, sem acesso.
  -- O front mostra a orientação de usar o e-mail institucional (T009d).
  if v_ra is null then
    return new;
  end if;

  insert into public.profiles (id, role, ra) values (new.id, 'student', v_ra);
  update public.student_roster set profile_id = new.id where ra = v_ra;
  return new;
end;
$$;
