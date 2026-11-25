-- T010. Processos de estágio: companies, internship_cases, tce_documents
-- (data-model.md; spec §3.1, RN-TCE-01..04, §6). Regras confiáveis ficam no banco:
-- o anexo do TCE é derivado do processo, o aluno não mexe em status nem em snapshot.

------------------------------------------------------------------------------
-- Funções de acesso (SECURITY DEFINER: evitam recursão de RLS entre as tabelas)
------------------------------------------------------------------------------

-- Coordenador de Estágio do curso do aluno (curso do roster = curso do perfil).
create function public.is_course_coordinator_of(p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    join public.profiles st on st.id = p_student
    join public.student_roster r on r.ra = st.ra
    where me.id = auth.uid()
      and me.role = 'internship_coordinator'
      and me.course is not null
      and r.course = me.course
  )
$$;

revoke all on function public.is_course_coordinator_of(uuid) from public;
grant execute on function public.is_course_coordinator_of(uuid) to authenticated;

------------------------------------------------------------------------------
-- companies (concedente)
--
-- Tem CPF do representante legal: cada concedente é visível só a quem a cadastrou e
-- ao coordenador dos processos que a usam (não há catálogo compartilhado entre alunos).
------------------------------------------------------------------------------
create table public.companies (
  id               uuid primary key default gen_random_uuid(),
  created_by       uuid not null default auth.uid() references public.profiles (id),
  legal_name       text not null check (btrim(legal_name) <> ''),
  tax_id_type      text not null check (tax_id_type in ('cnpj', 'cpf', 'crea')),
  tax_id_value     text,
  address          text,
  address_district text,
  address_zip      text check (address_zip is null or address_zip ~ '^\d{5}-?\d{3}$'),
  address_city     text,
  address_state    text check (address_state is null or address_state ~ '^[A-Z]{2}$'),
  phone            text,
  email            text,
  website          text,
  legal_rep_name   text,
  legal_rep_role   text,
  legal_rep_cpf    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index companies_created_by_idx on public.companies (created_by);

------------------------------------------------------------------------------
-- internship_cases
------------------------------------------------------------------------------
create table public.internship_cases (
  id                 uuid primary key default gen_random_uuid(),
  student_id         uuid not null default auth.uid() references public.profiles (id),
  modality           text not null check (modality in ('conventional', 'equivalence')),
  is_mandatory       boolean,
  is_paid            boolean,
  status             text not null default 'open'
                     check (status in ('open', 'active', 'extended', 'terminated_early', 'completed')),
  valid_start_date   date,  -- RN-PAE-01: só quando o PAE é aprovado
  current_end_date   date,  -- RN-TATCE-03
  is_pcd_exception   boolean not null default false,  -- RN-TCE-04
  pcd_justification  text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- Não existe modelo oficial de estágio não obrigatório sem remuneração (spec §2.1).
  constraint internship_cases_nonmandatory_is_paid check (not (is_mandatory = false and is_paid = false)),
  constraint internship_cases_pcd_justified check (not is_pcd_exception or btrim(coalesce(pcd_justification, '')) <> '')
);

create index internship_cases_student_idx on public.internship_cases (student_id);

------------------------------------------------------------------------------
-- tce_documents
--
-- annex_type e company_tax_id_type são derivados pelo banco (RN-TCE-01/02).
-- student_snapshot/company_snapshot/generated_at (RN-IMP-08) só são gravados por
-- função do servidor na primeira geração (T014) — o cliente não tem grant de escrita.
-- insurance_copy_file_id / signed_file_id entram com a tabela documents (T016).
------------------------------------------------------------------------------
create table public.tce_documents (
  id                      uuid primary key default gen_random_uuid(),
  case_id                 uuid not null unique references public.internship_cases (id),
  company_id              uuid not null references public.companies (id),
  annex_type              text not null check (annex_type in ('A', 'B', 'C')),
  company_tax_id_type     text not null check (company_tax_id_type in ('cnpj', 'cpf', 'crea')),
  weekly_hours            numeric check (weekly_hours > 0 and weekly_hours <= 40),
  work_start              time,
  work_end                time,
  break_start             time,
  break_end               time,
  last_weekday            text check (last_weekday in ('fri', 'sat')),
  monthly_stipend         numeric check (monthly_stipend >= 0),
  insurance_policy_number text,
  insurance_company       text,
  start_date              date,
  end_date                date,
  status                  text not null default 'draft'
                          check (status in ('draft', 'generated', 'awaiting_signatures', 'signed')),
  student_snapshot        jsonb,
  company_snapshot        jsonb,
  generated_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint tce_documents_work_hours check (work_end is null or work_start is null or work_end > work_start),
  constraint tce_documents_break check (
    break_start is null or break_end is null or (break_end > break_start
      and (work_start is null or break_start >= work_start)
      and (work_end is null or break_end <= work_end))
  ),
  constraint tce_documents_dates check (end_date is null or start_date is null or end_date > start_date),
  constraint tce_documents_annex_c_unpaid check (annex_type <> 'C' or monthly_stipend is null)
);

create index tce_documents_company_idx on public.tce_documents (company_id);

-- Acesso por processo (depois das tabelas: funções SQL têm o corpo validado na criação).
create function public.is_case_owner(p_case uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.internship_cases c where c.id = p_case and c.student_id = auth.uid())
$$;

create function public.is_case_coordinator(p_case uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.internship_cases c
    where c.id = p_case and public.is_course_coordinator_of(c.student_id)
  )
$$;

revoke all on function public.is_case_owner(uuid), public.is_case_coordinator(uuid) from public;
grant execute on function public.is_case_owner(uuid), public.is_case_coordinator(uuid) to authenticated;

------------------------------------------------------------------------------
-- Triggers de regra de negócio
------------------------------------------------------------------------------

-- Aluno não altera dono, modalidade, status nem datas oficiais do processo; e
-- obrigatoriedade/remuneração só mudam enquanto o TCE não saiu do rascunho.
create function public.internship_cases_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.student_id is distinct from old.student_id or new.modality is distinct from old.modality then
    raise exception 'Aluno e modalidade do processo não podem ser alterados.' using errcode = '42501';
  end if;

  if (select public.current_app_role()) = 'student' and (
       new.status is distinct from old.status
       or new.valid_start_date is distinct from old.valid_start_date
       or new.current_end_date is distinct from old.current_end_date) then
    raise exception 'Status e datas oficiais do processo são definidos pelo sistema/coordenação.'
      using errcode = '42501';
  end if;

  if (new.is_mandatory is distinct from old.is_mandatory or new.is_paid is distinct from old.is_paid)
     and exists (select 1 from public.tce_documents t where t.case_id = new.id and t.status <> 'draft') then
    raise exception 'Obrigatoriedade e remuneração não mudam depois que o TCE foi gerado.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger internship_cases_guard
  before update on public.internship_cases
  for each row execute function public.internship_cases_guard();

-- RN-TCE-01/02/04 + proteção de status do TCE.
create function public.tce_documents_derive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case    public.internship_cases;
  v_company public.companies;
  v_role    text := (select public.current_app_role());
begin
  select * into v_case from public.internship_cases where id = new.case_id;
  if v_case.modality is distinct from 'conventional' then
    raise exception 'TCE só existe em processo de estágio convencional.' using errcode = '23514';
  end if;
  if v_case.is_mandatory is null or v_case.is_paid is null then
    raise exception 'Defina se o estágio é obrigatório e se é remunerado antes do TCE (RN-TCE-01).'
      using errcode = '23514';
  end if;

  -- RN-TCE-01: o anexo decorre das respostas, nunca é escolhido.
  new.annex_type := case
    when v_case.is_mandatory and v_case.is_paid then 'B'
    when v_case.is_mandatory then 'C'
    else 'A'
  end;

  select * into v_company from public.companies where id = new.company_id;
  -- A concedente tem que ser do próprio aluno (o id de outra não é visível, mas
  -- poderia ser adivinhado) — o coordenador do curso pode corrigir o vínculo.
  if v_company.created_by is distinct from v_case.student_id and v_role <> 'internship_coordinator' then
    raise exception 'Concedente não pertence a este aluno.' using errcode = '42501';
  end if;
  new.company_tax_id_type := v_company.tax_id_type;  -- RN-TCE-02
  if new.annex_type in ('A', 'B') and v_company.tax_id_type <> 'cnpj' then
    raise exception 'Não há modelo oficial de TCE remunerado para concedente % — procure a coordenação de estágio.',
      upper(v_company.tax_id_type) using errcode = '23514';
  end if;

  -- RN-TCE-04: até 2 anos na mesma concedente, salvo estagiário com deficiência.
  if new.start_date is not null and new.end_date is not null
     and new.end_date > new.start_date + interval '2 years' and not v_case.is_pcd_exception then
    raise exception 'O estágio não pode passar de 2 anos na mesma concedente (RN-TCE-04).'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' and v_role = 'student' then
    if old.status = 'signed' then
      raise exception 'TCE assinado não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status = 'signed' then
      raise exception 'O TCE fica "assinado" com o envio do documento assinado (T016).' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'INSERT' and v_role = 'student' and new.status <> 'draft' then
    raise exception 'TCE novo começa como rascunho.' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger tce_documents_derive
  before insert or update on public.tce_documents
  for each row execute function public.tce_documents_derive();

-- Mudou obrigatoriedade/remuneração (só possível com TCE em rascunho): recalcula o
-- anexo do TCE. Se a combinação nova não couber (ex.: virou não remunerado com bolsa
-- preenchida), o próprio tce_documents_derive recusa e a alteração inteira é desfeita.
create function public.internship_cases_rederive_tce()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_mandatory is distinct from old.is_mandatory or new.is_paid is distinct from old.is_paid then
    update public.tce_documents set company_id = company_id where case_id = new.id;
  end if;
  return null;
end;
$$;

create trigger internship_cases_rederive_tce
  after update on public.internship_cases
  for each row execute function public.internship_cases_rederive_tce();

revoke all on function public.internship_cases_rederive_tce() from public, anon, authenticated;

create trigger companies_touch before update on public.companies
  for each row execute function public.touch_updated_at();
create trigger internship_cases_touch before update on public.internship_cases
  for each row execute function public.touch_updated_at();
create trigger tce_documents_touch before update on public.tce_documents
  for each row execute function public.touch_updated_at();

revoke all on function public.internship_cases_guard(), public.tce_documents_derive() from public, anon, authenticated;

------------------------------------------------------------------------------
-- Grants (por coluna) e RLS
------------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.internship_cases enable row level security;
alter table public.tce_documents enable row level security;

revoke all on public.companies, public.internship_cases, public.tce_documents from anon, authenticated;

grant select on public.companies, public.internship_cases, public.tce_documents to authenticated;

grant insert (legal_name, tax_id_type, tax_id_value, address, address_district, address_zip, address_city,
              address_state, phone, email, website, legal_rep_name, legal_rep_role, legal_rep_cpf)
  on public.companies to authenticated;
grant update (legal_name, tax_id_type, tax_id_value, address, address_district, address_zip, address_city,
              address_state, phone, email, website, legal_rep_name, legal_rep_role, legal_rep_cpf)
  on public.companies to authenticated;

grant insert (modality, is_mandatory, is_paid, is_pcd_exception, pcd_justification)
  on public.internship_cases to authenticated;
grant update (is_mandatory, is_paid, is_pcd_exception, pcd_justification, status, valid_start_date, current_end_date)
  on public.internship_cases to authenticated;

grant insert (case_id, company_id, weekly_hours, work_start, work_end, break_start, break_end, last_weekday,
              monthly_stipend, insurance_policy_number, insurance_company, start_date, end_date)
  on public.tce_documents to authenticated;
grant update (company_id, weekly_hours, work_start, work_end, break_start, break_end, last_weekday,
              monthly_stipend, insurance_policy_number, insurance_company, start_date, end_date, status)
  on public.tce_documents to authenticated;

-- companies
create policy companies_select on public.companies
  for select to authenticated
  using (
    created_by = (select auth.uid())
    or exists (
      select 1 from public.tce_documents t
      where t.company_id = companies.id and public.is_case_coordinator(t.case_id)
    )
  );

create policy companies_insert on public.companies
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select public.current_app_role()) in ('student', 'internship_coordinator')
  );

create policy companies_update on public.companies
  for update to authenticated
  using (
    created_by = (select auth.uid())
    or exists (
      select 1 from public.tce_documents t
      where t.company_id = companies.id and public.is_case_coordinator(t.case_id)
    )
  );

-- internship_cases: aluno vê/edita os próprios; coordenador os do seu curso; admin nada.
create policy internship_cases_select on public.internship_cases
  for select to authenticated
  using (student_id = (select auth.uid()) or public.is_course_coordinator_of(student_id));

create policy internship_cases_insert on public.internship_cases
  for insert to authenticated
  with check (student_id = (select auth.uid()) and (select public.current_app_role()) = 'student');

create policy internship_cases_update on public.internship_cases
  for update to authenticated
  using (student_id = (select auth.uid()) or public.is_course_coordinator_of(student_id));

-- tce_documents
create policy tce_documents_select on public.tce_documents
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));

create policy tce_documents_insert on public.tce_documents
  for insert to authenticated
  with check (public.is_case_owner(case_id) and (select public.current_app_role()) = 'student');

create policy tce_documents_update on public.tce_documents
  for update to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));
