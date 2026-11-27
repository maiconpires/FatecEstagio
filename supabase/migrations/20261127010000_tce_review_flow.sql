-- T016 / T020. Fluxo do TCE com análise obrigatória do coordenador (spec §8, "Fluxo do
-- TCE e papel dos uploads", 2026-11-27):
--
--   draft ──submit_tce──▶ submitted ──review_tce(approve)──▶ approved ──register_tce_signed──▶ signed
--     ▲                      │                                  │
--     └── changes_requested ◀┴──────── review_tce(request_changes, motivo) ◀┘
--
-- - O aluno só edita em draft/changes_requested; em análise, aprovado ou assinado,
--   ninguém altera o conteúdo — o coordenador pede correção.
-- - Os dados do aluno e da concedente são copiados a cada envio (o coordenador analisa
--   o espelho com essa cópia) e ficam definitivos na aprovação (RN-IMP-08).
-- - O .docx só é gerado com o TCE aprovado; a assinatura é registrada pelo
--   coordenador (sem upload) e põe o processo em "Arquivado temporariamente" (active).
-- - Toda transição grava review_events (RF-12).
--
-- Dados existentes: só havia o TCE do aluno de teste em "generated" (fluxo antigo, sem
-- análise). TCEs em generated/awaiting_signatures voltam a rascunho e perdem a cópia:
-- no fluxo novo ela é feita no envio para análise.

------------------------------------------------------------------------------
-- review_events (RF-12)
------------------------------------------------------------------------------
create table public.review_events (
  id            uuid primary key default gen_random_uuid(),
  case_id       uuid not null references public.internship_cases (id),
  subject_table text not null check (subject_table in ('tce_documents', 'internship_cases')),
  subject_id    uuid not null,
  from_status   text,
  to_status     text not null,
  reason        text,
  actor_id      uuid not null references public.profiles (id),
  created_at    timestamptz not null default now()
);

create index review_events_case_idx on public.review_events (case_id, created_at);

alter table public.review_events enable row level security;
revoke all on public.review_events from anon, authenticated;
grant select on public.review_events to authenticated;

-- Só leitura para o cliente: os eventos são gravados pelas funções de transição.
create policy review_events_select on public.review_events
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));

------------------------------------------------------------------------------
-- tce_documents: estados e colunas do fluxo de análise
------------------------------------------------------------------------------
update public.tce_documents
   set status = 'draft', student_snapshot = null, company_snapshot = null, generated_at = null
 where status in ('generated', 'awaiting_signatures');

alter table public.tce_documents drop constraint tce_documents_status_check;
alter table public.tce_documents
  add constraint tce_documents_status_check
  check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'signed'));

alter table public.tce_documents
  add column submitted_at timestamptz,
  add column review_note  text,          -- motivo da última correção pedida (aparece ao aluno)
  add column approved_at  timestamptz,
  add column approved_by  uuid references public.profiles (id),
  add column signed_on    date;          -- data da assinatura, registrada pelo coordenador

comment on column public.tce_documents.generated_at is 'primeira vez que o .docx aprovado foi baixado';

-- Status só muda pelas funções de transição (e o trigger confere com a flag).
revoke update (status) on public.tce_documents from authenticated;

------------------------------------------------------------------------------
-- Funções internas (sem grant para o cliente)
------------------------------------------------------------------------------
create function public.sp_today()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- Cadastro + dados complementares do aluno do processo (formato do student_snapshot).
create function public.tce_student_data(p_case uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'ra', r.ra, 'full_name', r.full_name, 'social_name', r.social_name, 'cpf', r.cpf, 'rg', r.rg,
           'birth_date', r.birth_date, 'nationality', r.nationality, 'birthplace', r.birthplace, 'sex', r.sex,
           'email_institutional', r.email_institutional, 'email1', r.email1, 'email2', r.email2,
           'phone1', r.phone1, 'phone2', r.phone2, 'course', r.course, 'semester', r.semester,
           'address_street', d.address_street, 'address_district', d.address_district,
           'address_city', d.address_city, 'address_state', d.address_state, 'address_zip', d.address_zip,
           'preferred_phone', d.preferred_phone, 'preferred_email', d.preferred_email)
    from public.internship_cases c
    join public.profiles p on p.id = c.student_id
    join public.student_roster r on r.ra = p.ra
    left join public.student_profile_details d on d.profile_id = c.student_id
   where c.id = p_case
$$;

create function public.tce_company_data(p_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(c) - 'created_by' - 'created_at' - 'updated_at' from public.companies c where c.id = p_company
$$;

-- O que falta para enviar o TCE (mesmos rótulos de missingForGeneration no front).
create function public.tce_pending(p_tce public.tce_documents, p_company jsonb, p_student jsonb)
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
  if p_tce.break_start is null then v := v || 'Início do intervalo'::text; end if;
  if p_tce.break_end is null then v := v || 'Fim do intervalo'::text; end if;
  if p_tce.last_weekday is null then v := v || 'Dias da semana'::text; end if;
  if p_tce.weekly_hours is null then v := v || 'Horas semanais'::text; end if;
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

-- constitution §4: o estágio não começa antes da assinatura, que é posterior a hoje.
create function public.tce_assert_not_retroactive(p_tce public.tce_documents)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_tce.start_date < public.sp_today() then
    raise exception 'O início da vigência (%) já passou: o estágio só pode começar depois da assinatura do TCE. Ajuste a vigência.',
      to_char(p_tce.start_date, 'DD/MM/YYYY') using errcode = '23514';
  end if;
end;
$$;

-- Muda o status do TCE (com a flag que o trigger exige) e registra o evento.
create function public.tce_transition(p_tce public.tce_documents, p_to text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.tce_transition', 'on', true);
  update public.tce_documents set status = p_to where id = p_tce.id;
  perform set_config('app.tce_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_tce.case_id, 'tce_documents', p_tce.id, p_tce.status, p_to, p_reason, auth.uid());
end;
$$;

-- Dados que o .docx usa (formato que src/features/tce/tceDocument.ts espera).
create function public.tce_payload(p_tce public.tce_documents, p_student jsonb, p_company jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inst public.institution_settings;
begin
  select * into v_inst from public.institution_settings;
  if not found then
    raise exception 'Os dados da Fatec para o bloco de assinatura não estão configurados — avise a coordenação de estágio.'
      using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'annex_type', p_tce.annex_type,
    'company_tax_id_type', p_tce.company_tax_id_type,
    'status', p_tce.status,
    'generated_at', p_tce.generated_at,
    'student', p_student,
    'company', p_company,
    'tce', to_jsonb(p_tce) - 'student_snapshot' - 'company_snapshot' - 'created_at' - 'updated_at',
    'institution', jsonb_build_object(
      'unit_coordinator_name', v_inst.unit_coordinator_name,
      'unit_coordinator_cpf', v_inst.unit_coordinator_cpf,
      'unit_coordinator_email', v_inst.unit_coordinator_email,
      'signature_place', v_inst.signature_place)
  );
end;
$$;

revoke all on function public.sp_today(), public.tce_student_data(uuid), public.tce_company_data(uuid),
  public.tce_pending(public.tce_documents, jsonb, jsonb), public.tce_assert_not_retroactive(public.tce_documents),
  public.tce_transition(public.tce_documents, text, text), public.tce_payload(public.tce_documents, jsonb, jsonb)
  from public, anon, authenticated;

-- A versão de 20261126000000 também é interna agora (substituída pelas funções abaixo).
drop function public.generate_tce(uuid);

------------------------------------------------------------------------------
-- Triggers: conteúdo travado fora de rascunho/correção; status só por transição
------------------------------------------------------------------------------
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

  -- RN-TCE-04: até 2 anos na mesma concedente, salvo estagiário com deficiência.
  if new.start_date is not null and new.end_date is not null
     and new.end_date > new.start_date + interval '2 years' and not v_case.is_pcd_exception then
    raise exception 'O estágio não pode passar de 2 anos na mesma concedente (RN-TCE-04).'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- Obrigatoriedade/remuneração (que decidem o anexo) só mudam com o TCE editável.
create or replace function public.internship_cases_guard()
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
     and exists (select 1 from public.tce_documents t
                  where t.case_id = new.id and t.status not in ('draft', 'changes_requested')) then
    raise exception 'Obrigatoriedade e remuneração não mudam com o TCE em análise, aprovado ou assinado.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.tce_documents_derive(), public.internship_cases_guard() from public, anon, authenticated;

------------------------------------------------------------------------------
-- rpc: espelho, envio, decisão, assinatura e geração
------------------------------------------------------------------------------

-- Dados do espelho/documento, sem efeito colateral. Em rascunho/correção usa os dados
-- atuais e informa as pendências; nos demais estados, a cópia enviada/aprovada.
create function public.tce_document_data(p_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tce     public.tce_documents;
  v_student jsonb;
  v_company jsonb;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case;
  if not found then
    raise exception 'Este processo ainda não tem TCE.' using errcode = 'P0002';
  end if;

  if v_tce.status in ('draft', 'changes_requested') then
    v_student := public.tce_student_data(p_case);
    v_company := public.tce_company_data(v_tce.company_id);
  else
    v_student := v_tce.student_snapshot;
    v_company := v_tce.company_snapshot;
  end if;

  return public.tce_payload(v_tce, v_student, v_company)
    || jsonb_build_object('pending', to_jsonb(public.tce_pending(v_tce, v_company, v_student)));
end;
$$;

-- Aluno envia para análise: confere pendências e vigência e copia os dados.
create function public.submit_tce(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tce     public.tce_documents;
  v_student jsonb;
  v_company jsonb;
  v_missing text[];
begin
  if not public.is_case_owner(p_case) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia o TCE para análise.' using errcode = '42501';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem TCE.' using errcode = 'P0002';
  end if;
  if v_tce.status not in ('draft', 'changes_requested') then
    raise exception 'Este TCE já foi enviado para análise.' using errcode = '23514';
  end if;

  v_student := public.tce_student_data(p_case);
  v_company := public.tce_company_data(v_tce.company_id);
  v_missing := public.tce_pending(v_tce, v_company, v_student);
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o TCE: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;
  perform public.tce_assert_not_retroactive(v_tce);

  perform set_config('app.tce_transition', 'on', true);
  update public.tce_documents
     set student_snapshot = v_student, company_snapshot = v_company, submitted_at = now()
   where id = v_tce.id;
  perform public.tce_transition(v_tce, 'submitted', null);
end;
$$;

-- Coordenador decide: 'approve' (em análise → aprovado) ou 'request_changes'
-- (em análise ou aprovado → correção solicitada, motivo obrigatório).
create function public.review_tce(p_case uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tce    public.tce_documents;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso analisa o TCE.' using errcode = '42501';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem TCE.' using errcode = 'P0002';
  end if;

  if p_decision = 'approve' then
    if v_tce.status <> 'submitted' then
      raise exception 'Só um TCE em análise pode ser aprovado.' using errcode = '23514';
    end if;
    perform public.tce_assert_not_retroactive(v_tce);
    perform set_config('app.tce_transition', 'on', true);
    update public.tce_documents set approved_at = now(), approved_by = auth.uid(), review_note = null
     where id = v_tce.id;
    perform public.tce_transition(v_tce, 'approved', v_reason);
  elsif p_decision = 'request_changes' then
    if v_tce.status not in ('submitted', 'approved') then
      raise exception 'Só um TCE em análise ou aprovado pode voltar para correção.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    perform set_config('app.tce_transition', 'on', true);
    update public.tce_documents set review_note = v_reason, approved_at = null, approved_by = null
     where id = v_tce.id;
    perform public.tce_transition(v_tce, 'changes_requested', v_reason);
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

-- Coordenador registra o TCE assinado entregue: processo vai a "Arquivado
-- temporariamente" (active). A assinatura não pode ser posterior ao início da vigência.
create function public.register_tce_signed(p_case uuid, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tce  public.tce_documents;
  v_case public.internship_cases;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso registra o TCE assinado.' using errcode = '42501';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case for update;
  if not found or v_tce.status <> 'approved' then
    raise exception 'Só um TCE aprovado pode ser registrado como assinado.' using errcode = '23514';
  end if;
  if p_signed_on is null or p_signed_on > public.sp_today() then
    raise exception 'Informe a data da assinatura (não pode ser futura).' using errcode = '23514';
  end if;
  if p_signed_on < v_tce.approved_at::date then
    raise exception 'A assinatura não pode ser anterior à aprovação do TCE.' using errcode = '23514';
  end if;
  if p_signed_on > v_tce.start_date then
    raise exception 'Assinado depois do início da vigência (%): o estágio não pode começar antes da assinatura. Peça correção da vigência.',
      to_char(v_tce.start_date, 'DD/MM/YYYY') using errcode = '23514';
  end if;

  perform set_config('app.tce_transition', 'on', true);
  update public.tce_documents set signed_on = p_signed_on where id = v_tce.id;
  perform public.tce_transition(v_tce, 'signed', null);

  select * into v_case from public.internship_cases where id = p_case for update;
  if v_case.status = 'open' then
    update public.internship_cases set status = 'active' where id = p_case;
    insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
    values (p_case, 'internship_cases', p_case, 'open', 'active', 'TCE assinado entregue', auth.uid());
  end if;
end;
$$;

-- Documento para impressão: só com o TCE aprovado (ou assinado, para reimpressão), a
-- partir da cópia aprovada. Marca a 1ª impressão em generated_at.
create function public.generate_tce(p_case uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tce public.tce_documents;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem TCE.' using errcode = 'P0002';
  end if;
  if v_tce.status not in ('approved', 'signed') then
    raise exception 'O TCE só pode ser impresso depois de aprovado pelo coordenador de estágio.' using errcode = '23514';
  end if;
  if v_tce.status = 'approved' then
    perform public.tce_assert_not_retroactive(v_tce);
  end if;

  if v_tce.generated_at is null then
    perform set_config('app.tce_transition', 'on', true);
    update public.tce_documents set generated_at = now() where id = v_tce.id returning * into v_tce;
    perform set_config('app.tce_transition', 'off', true);
  end if;
  return public.tce_payload(v_tce, v_tce.student_snapshot, v_tce.company_snapshot);
end;
$$;

revoke all on function public.tce_document_data(uuid), public.submit_tce(uuid), public.review_tce(uuid, text, text),
  public.register_tce_signed(uuid, date), public.generate_tce(uuid) from public, anon;
grant execute on function public.tce_document_data(uuid), public.submit_tce(uuid), public.review_tce(uuid, text, text),
  public.register_tce_signed(uuid, date), public.generate_tce(uuid) to authenticated;
