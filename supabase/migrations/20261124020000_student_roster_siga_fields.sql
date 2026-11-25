-- T009e. Campos do exportador do SIGA em student_roster (spec §5.1 e §8, 2026-11-25):
-- nome social, nascimento, nacionalidade, naturalidade, sexo e e-mail institucional
-- (CPS). E-mails passam a ser três (institucional + até 2 pessoais); basta um, e
-- qualquer um deles vincula a conta de login (RN-IMP-04/05).

alter table public.student_roster
  add column social_name         text,
  add column birth_date          date,
  add column nationality         text,
  add column birthplace          text,
  add column sex                 text,
  add column email_institutional extensions.citext;

alter table public.student_roster alter column email1 drop not null;

alter table public.student_roster
  add constraint student_roster_has_email
  check (num_nonnulls(email_institutional, email1, email2) > 0);

create index student_roster_email_inst_idx on public.student_roster (email_institutional);

------------------------------------------------------------------------------
-- import_student_roster (mesma assinatura: grants mantidos pelo "or replace")
--
-- p_rows: array JSON de objetos com as chaves
--   ra, full_name, social_name, cpf, rg, birth_date (AAAA-MM-DD), nationality,
--   birthplace, sex, email_institutional, email1, email2, phone1, phone2, course,
--   semester e, opcionalmente, line (nº da linha na planilha, usado só no relatório
--   de erros). Exige ao menos um dos três e-mails.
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
  v_mails     text[];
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
    v_mails := array_remove(array[v_inst, v_email1, v_email2], null);
    if cardinality(v_mails) = 0 then
      v_msgs := v_msgs || 'Sem e-mail (Institucional, Email1 ou Email2)'::text;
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
    if v_mails && v_seen_mail then
      v_msgs := v_msgs || 'E-mail repetido em outro RA da planilha'::text;
    end if;

    -- E-mail já usado por outro RA na base: o vínculo de login ficaria ambíguo (RN-IMP-05).
    if v_ra is not null and exists (
      select 1 from public.student_roster r
      where r.ra <> v_ra
        and (lower(r.email_institutional::text) = any (v_mails)
             or lower(r.email1::text) = any (v_mails)
             or lower(r.email2::text) = any (v_mails))
    ) then
      v_msgs := v_msgs || 'E-mail já cadastrado para outro RA'::text;
    end if;

    if cardinality(v_msgs) > 0 then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', coalesce((v_row ->> 'line')::integer, v_idx), 'ra', v_ra, 'errors', to_jsonb(v_msgs)));
      continue;
    end if;

    v_seen_ra := v_seen_ra || v_ra;
    v_seen_mail := v_seen_mail || v_mails;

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
-- handle_new_user: vincula também pelo e-mail institucional
------------------------------------------------------------------------------
create or replace function public.handle_new_user()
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
