-- Ajustes do teste completo de 2026-11-27 (spec §8, "Ajustes após o teste completo"):
--
-- 1. Obrigatoriedade derivada do período do aluno, informado na abertura do processo:
--    cursos semestrais a partir do 4º semestre; ADS AMS (anual, 2 anos) a partir do 2º
--    ano. Regras por curso em course_settings (curso sem linha = semestral, 6, a partir
--    do 4º). O semestre do PAE passa a vir do processo.
-- 2. Horas semanais calculadas pelo banco (horas por dia sem o intervalo × dias) e
--    obrigatoriamente inteiras. Intervalo opcional: os dois horários ou nenhum, mínimo
--    de 10 minutos.
-- 3. PAE pode ser preenchido a qualquer momento depois de salvo o TCE e sempre mostra os
--    dados atuais do TCE enquanto este está editável; envio exige o TCE enviado,
--    aprovação exige o TCE aprovado (como antes).
-- 4. E-mail da concedente e do supervisor conferidos no banco.

------------------------------------------------------------------------------
-- 1. Período do aluno e obrigatoriedade
------------------------------------------------------------------------------
create table public.course_settings (
  course         text primary key,  -- como vem do SIGA (student_roster.course)
  period_kind    text not null check (period_kind in ('semester', 'year')),
  period_count   smallint not null check (period_count between 1 and 12),
  mandatory_from smallint not null check (mandatory_from >= 1),
  constraint course_settings_mandatory_within check (mandatory_from <= period_count)
);

insert into public.course_settings (course, period_kind, period_count, mandatory_from) values
  ('ANÁLISE E DESENV. DE SISTEMAS', 'semester', 6, 4),
  ('ADS AMS', 'year', 2, 2);

alter table public.course_settings enable row level security;
revoke all on public.course_settings from anon, authenticated;
grant select on public.course_settings to authenticated;
create policy course_settings_select on public.course_settings for select to authenticated using (true);

-- Regra do curso; curso sem linha = semestral, 6 semestres, obrigatório a partir do 4º.
create function public.course_rule(p_course text)
returns public.course_settings
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s from public.course_settings s where s.course = p_course),
    row(p_course, 'semester', 6, 4)::public.course_settings)
$$;

alter table public.internship_cases
  add column student_period smallint check (student_period between 1 and 12);

-- O semestre que o aluno informou no PAE vira o período do processo.
update public.internship_cases c
   set student_period = nullif(regexp_replace(p.student_semester, '\D', '', 'g'), '')::smallint
  from public.pae_documents p
 where p.case_id = c.id and p.student_semester ~ '\d';

-- Convencional: período obrigatório na abertura; obrigatoriedade derivada dele.
create function public.internship_cases_derive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule  public.course_settings;
  v_label text;
begin
  if new.modality <> 'conventional' then
    return new;
  end if;
  if new.student_period is null then
    if tg_op = 'INSERT' then
      raise exception 'Informe o semestre (ou ano) que você está cursando.' using errcode = '23514';
    end if;
    return new;  -- processo antigo, sem período informado
  end if;

  select (public.course_rule(r.course)).* into v_rule
    from public.profiles p join public.student_roster r on r.ra = p.ra
   where p.id = new.student_id;
  if v_rule.period_kind is null then
    v_rule := public.course_rule(null);
  end if;
  v_label := case v_rule.period_kind when 'year' then 'ano' else 'semestre' end;
  if new.student_period > v_rule.period_count then
    raise exception 'O curso tem % %s.', v_rule.period_count, v_label using errcode = '23514';
  end if;

  new.is_mandatory := new.student_period >= v_rule.mandatory_from;
  if not new.is_mandatory and new.is_paid is distinct from true then
    raise exception 'Antes do %º % o estágio é não obrigatório e precisa ser remunerado: não há modelo oficial de estágio não obrigatório sem bolsa.',
      v_rule.mandatory_from, v_label using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Nome em ordem alfabética antes de internship_cases_guard: o guard vê a
-- obrigatoriedade já derivada (e trava a mudança com o TCE fora de rascunho/correção).
create trigger internship_cases_derive
  before insert or update on public.internship_cases
  for each row execute function public.internship_cases_derive();

revoke all on function public.internship_cases_derive(), public.course_rule(text) from public, anon, authenticated;

revoke insert (is_mandatory), update (is_mandatory) on public.internship_cases from authenticated;
grant insert (student_period), update (student_period) on public.internship_cases to authenticated;

------------------------------------------------------------------------------
-- 2. Jornada: horas semanais calculadas e intervalo opcional
------------------------------------------------------------------------------
alter table public.tce_documents
  add constraint tce_documents_break_pair check ((break_start is null) = (break_end is null)),
  add constraint tce_documents_break_min check (break_start is null or break_end - break_start >= interval '10 minutes');

revoke insert (weekly_hours), update (weekly_hours) on public.tce_documents from authenticated;

------------------------------------------------------------------------------
-- 4. E-mails
------------------------------------------------------------------------------
alter table public.companies
  add constraint companies_email_format check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
alter table public.pae_documents
  add constraint pae_documents_supervisor_email_format
  check (supervisor_email is null or supervisor_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

-- Mesma função de 20261127010000_tce_review_flow, com o cálculo das horas semanais.
create or replace function public.tce_documents_derive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case       public.internship_cases;
  v_company    public.companies;
  v_role       text := (select public.current_app_role());
  v_transition boolean := coalesce(current_setting('app.tce_transition', true), '') = 'on';
  v_minutes    numeric;
begin
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'TCE novo começa como rascunho.' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and not v_transition then
    if new.status is distinct from old.status then
      raise exception 'O status do TCE muda pelo envio para análise e pela decisão do coordenador.' using errcode = '42501';
    end if;
    if old.status not in ('draft', 'changes_requested') then
      raise exception 'TCE % não pode ser alterado — o coordenador de estágio pode pedir correção.',
        case old.status when 'submitted' then 'em análise' when 'approved' then 'aprovado' else 'assinado' end
        using errcode = '42501';
    end if;
  end if;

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

  -- Horas semanais = horas por dia (sem o intervalo) × dias; precisam fechar em horas
  -- inteiras (o TCE diz "perfazendo N horas semanais"). Calculadas, nunca digitadas.
  if new.work_start is not null and new.work_end is not null and new.last_weekday is not null then
    v_minutes := (extract(epoch from (new.work_end - new.work_start))
                  - coalesce(extract(epoch from (new.break_end - new.break_start)), 0)) / 60
                 * case new.last_weekday when 'sat' then 6 else 5 end;
    if mod(v_minutes, 60) <> 0 then
      raise exception 'O horário soma %h% por semana: a jornada semanal precisa fechar em horas inteiras. Ajuste o horário.',
        floor(v_minutes / 60), lpad(mod(v_minutes, 60)::int::text, 2, '0') using errcode = '23514';
    end if;
    new.weekly_hours := v_minutes / 60;
  else
    new.weekly_hours := null;
  end if;

  -- RN-TCE-04: até 2 anos na mesma concedente, salvo estagiário com deficiência.
  if new.start_date is not null and new.end_date is not null
     and new.end_date > new.start_date + interval '2 years' and not v_case.is_pcd_exception then
    raise exception 'O estágio não pode passar de 2 anos na mesma concedente (RN-TCE-04).'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.tce_documents_derive() from public, anon, authenticated;

-- O que falta para enviar o TCE (mesmos rótulos de missingForGeneration no front).
-- Intervalo é opcional e as horas semanais são calculadas (20261127030000).
create or replace function public.tce_pending(p_tce public.tce_documents, p_company jsonb, p_student jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v text[] := '{}';
  blank constant text := '^\s*$';
begin
  if coalesce(p_company ->> 'legal_name', '') ~ blank then v := v || 'Nome da concedente'::text; end if;
  if coalesce(p_company ->> 'tax_id_value', '') ~ blank then v := v || 'Número do documento da concedente'::text; end if;
  if coalesce(p_company ->> 'address', '') ~ blank then v := v || 'Endereço da concedente'::text; end if;
  if coalesce(p_company ->> 'address_district', '') ~ blank then v := v || 'Bairro da concedente'::text; end if;
  if coalesce(p_company ->> 'address_zip', '') ~ blank then v := v || 'CEP da concedente'::text; end if;
  if coalesce(p_company ->> 'address_city', '') ~ blank then v := v || 'Cidade da concedente'::text; end if;
  if coalesce(p_company ->> 'address_state', '') ~ blank then v := v || 'UF da concedente'::text; end if;
  if coalesce(p_company ->> 'legal_rep_name', '') ~ blank then v := v || 'Nome do representante legal'::text; end if;
  if coalesce(p_company ->> 'legal_rep_role', '') ~ blank then v := v || 'Cargo do representante legal'::text; end if;
  if coalesce(p_company ->> 'legal_rep_cpf', '') ~ blank then v := v || 'CPF do representante legal'::text; end if;
  if p_tce.work_start is null then v := v || 'Horário de entrada'::text; end if;
  if p_tce.work_end is null then v := v || 'Horário de saída'::text; end if;
  if p_tce.last_weekday is null then v := v || 'Dias da semana'::text; end if;
  if p_tce.start_date is null then v := v || 'Início da vigência'::text; end if;
  if p_tce.end_date is null then v := v || 'Fim da vigência'::text; end if;
  if coalesce(p_tce.insurance_policy_number, '') ~ blank then v := v || 'Número da apólice de seguro'::text; end if;
  if coalesce(p_tce.insurance_company, '') ~ blank then v := v || 'Seguradora'::text; end if;
  if p_tce.annex_type in ('A', 'B') and p_tce.monthly_stipend is null then v := v || 'Valor da bolsa-estágio'::text; end if;

  if p_student is null then
    v := v || 'Cadastro do aluno (planilha da secretaria)'::text;
  else
    if coalesce(p_student ->> 'rg', '') ~ blank then v := v || 'RG do aluno (cadastro da secretaria)'::text; end if;
    if coalesce(p_student ->> 'course', '') ~ blank then v := v || 'Curso do aluno (cadastro da secretaria)'::text; end if;
    if coalesce(p_student ->> 'address_street', '') ~ blank then v := v || 'Endereço do aluno'::text; end if;
    if coalesce(p_student ->> 'address_city', '') ~ blank then v := v || 'Cidade do aluno'::text; end if;
  end if;
  return v;
end;
$$;


------------------------------------------------------------------------------
-- 3. PAE desde o TCE salvo, com os dados atuais do TCE enquanto ele está editável
------------------------------------------------------------------------------

-- Mesma função de 20261127020000_pae; o PAE só exige que o TCE exista.
create or replace function public.pae_documents_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.pae_transition', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'PAE novo começa como rascunho.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.tce_documents t where t.case_id = new.case_id) then
      raise exception 'Salve o TCE antes de começar o PAE: o PAE usa a concedente, o horário e a vigência do TCE.'
        using errcode = '23514';
    end if;
  elsif not v_transition then
    if new.case_id is distinct from old.case_id then
      raise exception 'O processo do PAE não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception 'O status do PAE muda pelo envio para análise e pela decisão do coordenador.' using errcode = '42501';
    end if;
    if old.status not in ('draft', 'changes_requested') then
      raise exception 'PAE % não pode ser alterado — o coordenador de estágio pode pedir correção.',
        case old.status when 'submitted' then 'em análise' else 'aprovado' end using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Aluno e concedente que o PAE usa: os atuais com o TCE editável, a cópia enviada/
-- aprovada nos demais estados (a mesma regra do espelho do TCE).
create function public.tce_parties(p_tce public.tce_documents, out student jsonb, out company jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_tce.status in ('draft', 'changes_requested') then
    student := public.tce_student_data(p_tce.case_id);
    company := public.tce_company_data(p_tce.company_id);
  else
    student := p_tce.student_snapshot;
    company := p_tce.company_snapshot;
  end if;
end;
$$;

drop function public.pae_payload(public.pae_documents, public.tce_documents);
drop function public.pae_pending(public.pae_documents, public.tce_documents);
alter table public.pae_documents drop column student_semester;

-- O que falta para enviar o PAE (mesmos rótulos de paeMissing no front), incluindo o
-- que o PAE usa do TCE e do processo.
create function public.pae_pending(p_pae public.pae_documents, p_tce public.tce_documents,
                                   p_student jsonb, p_company jsonb, p_period smallint)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v       text[] := '{}';
  blank   constant text := '^\s*$';
  month   constant text := '^\d{4}-(0[1-9]|1[0-2])$';
  v_item  jsonb;
  v_idx   integer := 0;
  v_first text := to_char(p_tce.start_date, 'YYYY-MM');
  v_last  text := to_char(p_tce.end_date, 'YYYY-MM');
begin
  if p_period is null then v := v || 'Semestre ou ano do aluno no processo'::text; end if;
  if coalesce(p_company ->> 'legal_name', '') ~ blank or coalesce(p_company ->> 'address', '') ~ blank then
    v := v || 'No TCE: nome e endereço da concedente'::text;
  end if;
  if p_tce.work_start is null or p_tce.work_end is null or p_tce.last_weekday is null then
    v := v || 'No TCE: horário e dias da semana'::text;
  end if;
  if p_tce.start_date is null or p_tce.end_date is null then v := v || 'No TCE: vigência (início e fim)'::text; end if;
  if p_tce.annex_type in ('A', 'B') and p_tce.monthly_stipend is null then v := v || 'No TCE: valor da bolsa'::text; end if;
  if coalesce(p_student ->> 'address_street', '') ~ blank or coalesce(p_student ->> 'address_city', '') ~ blank then
    v := v || 'Seu endereço e cidade (em “Meus dados”)'::text;
  end if;

  if coalesce(p_pae.department, '') ~ blank then v := v || 'Divisão ou departamento do estágio'::text; end if;
  if coalesce(p_pae.supervisor_name, '') ~ blank then v := v || 'Nome do supervisor'::text; end if;
  if coalesce(p_pae.supervisor_role, '') ~ blank then v := v || 'Cargo do supervisor'::text; end if;
  if coalesce(p_pae.supervisor_phone, '') ~ blank then v := v || 'Telefone do supervisor'::text; end if;
  if coalesce(p_pae.supervisor_email, '') ~ blank then v := v || 'E-mail do supervisor'::text; end if;
  if p_pae.plan_defined_on is null then v := v || 'Data em que o plano foi definido'::text; end if;
  if jsonb_array_length(p_pae.schedule_items) = 0 then v := v || 'Ao menos uma atividade no cronograma'::text; end if;

  for v_item in select * from jsonb_array_elements(p_pae.schedule_items)
  loop
    v_idx := v_idx + 1;
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'activity', '') ~ blank
       or coalesce(v_item ->> 'description', '') ~ blank
       or coalesce(v_item ->> 'expected_result', '') ~ blank then
      v := v || format('Atividade %s: preencha atividade, descrição e resultado esperado', v_idx);
    end if;
    if coalesce(v_item ->> 'period_start', '') !~ month or coalesce(v_item ->> 'period_end', '') !~ month then
      v := v || format('Atividade %s: período (mês de início e de término)', v_idx);
    elsif v_item ->> 'period_end' < v_item ->> 'period_start' then
      v := v || format('Atividade %s: o término é antes do início', v_idx);
    elsif v_first is not null and v_last is not null
          and (v_item ->> 'period_start' < v_first or v_item ->> 'period_end' > v_last) then
      v := v || format('Atividade %s: período fora da vigência do TCE', v_idx);
    end if;
  end loop;
  return v;
end;
$$;

-- Dados do documento (formato que src/features/pae/paeDocument.ts espera).
create function public.pae_payload(p_pae public.pae_documents, p_tce public.tce_documents)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_case    public.internship_cases;
  v_parties record;
begin
  select * into v_case from public.internship_cases where id = p_pae.case_id;
  select * into v_parties from public.tce_parties(p_tce);
  return jsonb_build_object(
    'status', p_pae.status,
    'tce_status', p_tce.status,
    'is_mandatory', v_case.is_mandatory,
    'annex_type', p_tce.annex_type,
    'period', jsonb_build_object(
      'number', v_case.student_period,
      'kind', (public.course_rule(v_parties.student ->> 'course')).period_kind),
    'student', v_parties.student,
    'company', v_parties.company,
    'tce', to_jsonb(p_tce) - 'student_snapshot' - 'company_snapshot' - 'created_at' - 'updated_at',
    'pae', to_jsonb(p_pae) - 'created_at' - 'updated_at',
    'pending', to_jsonb(public.pae_pending(p_pae, p_tce, v_parties.student, v_parties.company, v_case.student_period)));
end;
$$;

revoke all on function public.tce_parties(public.tce_documents),
  public.pae_pending(public.pae_documents, public.tce_documents, jsonb, jsonb, smallint),
  public.pae_payload(public.pae_documents, public.tce_documents)
  from public, anon, authenticated;

-- Espelho do PAE: com qualquer estado do TCE (dados atuais enquanto ele está editável).
create or replace function public.pae_document_data(p_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pae public.pae_documents;
  v_tce public.tce_documents;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_pae from public.pae_documents where case_id = p_case;
  if not found then
    raise exception 'Este processo ainda não tem PAE.' using errcode = 'P0002';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case;
  return public.pae_payload(v_pae, v_tce);
end;
$$;

-- Envio: o TCE precisa estar ao menos enviado (o coordenador recebe os dois juntos).
create or replace function public.submit_pae(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pae     public.pae_documents;
  v_tce     public.tce_documents;
  v_missing jsonb;
begin
  if not public.is_case_owner(p_case) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia o PAE para análise.' using errcode = '42501';
  end if;
  select * into v_pae from public.pae_documents where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem PAE.' using errcode = 'P0002';
  end if;
  if v_pae.status not in ('draft', 'changes_requested') then
    raise exception 'Este PAE já foi enviado para análise.' using errcode = '23514';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case;
  if v_tce.status not in ('submitted', 'approved', 'signed') then
    raise exception 'Envie o TCE para análise antes do PAE: o coordenador analisa os dois juntos.' using errcode = '23514';
  end if;
  v_missing := public.pae_payload(v_pae, v_tce) -> 'pending';
  if jsonb_array_length(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o PAE: %.',
      (select string_agg(x, '; ') from jsonb_array_elements_text(v_missing) x) using errcode = '23514';
  end if;

  perform set_config('app.pae_transition', 'on', true);
  update public.pae_documents set submitted_at = now() where id = v_pae.id;
  perform public.pae_transition(v_pae, 'submitted', null);
end;
$$;

create or replace function public.generate_pae(p_case uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pae public.pae_documents;
  v_tce public.tce_documents;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_pae from public.pae_documents where case_id = p_case for update;
  if not found or v_pae.status <> 'approved' then
    raise exception 'O PAE só pode ser impresso depois de aprovado pelo coordenador de estágio.' using errcode = '23514';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case;
  if v_pae.generated_at is null then
    perform set_config('app.pae_transition', 'on', true);
    update public.pae_documents set generated_at = now() where id = v_pae.id returning * into v_pae;
    perform set_config('app.pae_transition', 'off', true);
  end if;
  return public.pae_payload(v_pae, v_tce);
end;
$$;
