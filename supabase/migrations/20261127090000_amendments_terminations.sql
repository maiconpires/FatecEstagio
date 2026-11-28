-- T040–T044. Termo Aditivo (TATCE) e Rescisão (RTCE) do TCE (spec §3.7, §3.8; decisões
-- em §8, "Aditivo e rescisão", 2026-11-27):
--
-- - Os dois seguem o fluxo do TCE: o aluno preenche, o coordenador analisa o espelho e
--   aprova ou pede correção, o aluno imprime e colhe as assinaturas, e o coordenador
--   registra o documento assinado (sem upload).
--     draft ──submit──▶ submitted ──review(approve)──▶ approved ──register_signed──▶ signed
--       ▲                  │                              │
--       └ changes_requested ◀┴──── review(request_changes) ◀┘
-- - TATCE (1:N por processo, um em andamento por vez): só com o TCE assinado
--   (RN-TATCE-02). A nova vigência começa no dia seguinte ao término em vigor e vale
--   quando o aditivo assinado é registrado: current_end_date e status "Prorrogado"
--   (RN-TATCE-03). O aditivo é assinado antes do término em vigor. Apólice nova e
--   correção de erro material da bolsa/auxílio-transporte são opcionais.
-- - RTCE (1:1): data e motivo (lista fixa). Registrada assinada, o processo vai a
--   "Rescindido" e fica imutável como o encerrado; não exige relatório final
--   (RN-RTCE-01) e não tem vínculo com equivalência (RN-RTCE-02, descartada).
-- - Aditivo e rescisão não andam juntos: não se envia um com o outro em análise/aprovado.
-- - Situação e datas oficiais do processo deixam de ter grant de escrita para o cliente:
--   só as funções do servidor as mudam (achado ao planejar a Fase 4).
-- - Correção: register_tce_signed comparava a assinatura com approved_at::date, que é a
--   data em UTC; aprovado depois das 21h (São Paulo), a assinatura do mesmo dia era
--   recusada como "anterior à aprovação". Agora usa a data de São Paulo.

------------------------------------------------------------------------------
-- Processo: situação e datas oficiais só pelas funções
------------------------------------------------------------------------------
revoke update (status, valid_start_date, current_end_date) on public.internship_cases from authenticated;

-- Mesma função de 20261127070000_evaluation_and_closing, com a rescisão tratada como o
-- encerramento: só pela função (flag app.case_transition) e, depois, imutável.
create or replace function public.internship_cases_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.case_transition', true), '') = 'on';
begin
  if not v_transition then
    if old.status in ('completed', 'terminated_early') then
      raise exception 'Processo encerrado não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status = 'completed' then
      raise exception 'O processo é encerrado pelo parecer final do coordenador (Encerrar o estágio).' using errcode = '42501';
    end if;
    if new.status = 'terminated_early' then
      raise exception 'O processo é rescindido pelo registro da rescisão assinada.' using errcode = '42501';
    end if;
  end if;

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

revoke all on function public.internship_cases_guard() from public, anon, authenticated;

alter table public.review_events drop constraint review_events_subject_table_check;
alter table public.review_events
  add constraint review_events_subject_table_check
  check (subject_table in ('tce_documents', 'pae_documents', 'partial_reports', 'final_reports',
                           'performance_evaluations', 'internship_cases', 'tce_amendments', 'tce_terminations'));

------------------------------------------------------------------------------
-- Correção: data da aprovação do TCE no fuso de São Paulo (igual a 20261127020000_pae)
------------------------------------------------------------------------------
create or replace function public.register_tce_signed(p_case uuid, p_signed_on date)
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
  if p_signed_on < (v_tce.approved_at at time zone 'America/Sao_Paulo')::date then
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

  perform public.case_refresh_valid_start(p_case);  -- RN-PAE-01, se o PAE já estiver aprovado
end;
$$;

------------------------------------------------------------------------------
-- Tabelas
------------------------------------------------------------------------------
create table public.tce_amendments (
  id                      uuid primary key default gen_random_uuid(),
  case_id                 uuid not null references public.internship_cases (id),
  sequence                smallint not null,  -- nº do aditivo no processo, derivado
  new_start_date          date,               -- derivado: dia seguinte ao término em vigor
  new_end_date            date,
  insurance_policy_number text,               -- nova apólice (opcional, em par com a seguradora)
  insurance_company       text,
  corrected_stipend       numeric check (corrected_stipend > 0),            -- retificação de erro material
  corrected_transport_aid numeric check (corrected_transport_aid > 0),
  status                  text not null default 'draft'
                          check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'signed')),
  student_snapshot        jsonb,
  submitted_at            timestamptz,
  review_note             text,
  approved_at             timestamptz,
  approved_by             uuid references public.profiles (id),
  signed_on               date,
  generated_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint tce_amendments_sequence unique (case_id, sequence),
  constraint tce_amendments_dates check (new_end_date is null or new_start_date is null or new_end_date > new_start_date),
  constraint tce_amendments_insurance_pair check ((insurance_policy_number is null) = (insurance_company is null)),
  constraint tce_amendments_transport_with_stipend check (corrected_transport_aid is null or corrected_stipend is not null)
);

-- Um aditivo em andamento por vez (os assinados ficam no histórico).
create unique index tce_amendments_one_open on public.tce_amendments (case_id) where status <> 'signed';

create table public.tce_terminations (
  id               uuid primary key default gen_random_uuid(),
  case_id          uuid not null unique references public.internship_cases (id),
  termination_date date,
  reason           text check (reason in ('clt_hired', 'company_initiative', 'enrollment_irregular', 'student_initiative')),
  status           text not null default 'draft'
                   check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'signed')),
  student_snapshot jsonb,
  submitted_at     timestamptz,
  review_note      text,
  approved_at      timestamptz,
  approved_by      uuid references public.profiles (id),
  signed_on        date,
  generated_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

------------------------------------------------------------------------------
-- Funções internas
------------------------------------------------------------------------------

-- Término da vigência em vigor: o do último aditivo assinado ou o do TCE.
create function public.case_effective_end(p_case uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(c.current_end_date, t.end_date)
    from public.internship_cases c
    left join public.tce_documents t on t.case_id = c.id
   where c.id = p_case
$$;

-- Aditivo ou rescisão podem ser abertos/enviados? (mensagem de erro ou null)
create function public.tce_change_blocker(p_case uuid, p_kind text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_case public.internship_cases;
  v_noun text := case p_kind when 'amendment' then 'O termo aditivo' else 'A rescisão' end;
begin
  select * into v_case from public.internship_cases where id = p_case;
  if v_case.modality is distinct from 'conventional' or v_case.status not in ('active', 'extended') then
    return v_noun || ' só existe para estágio convencional em andamento (TCE assinado).';
  end if;
  if not exists (select 1 from public.tce_documents where case_id = p_case and status = 'signed') then
    return v_noun || ' exige o TCE assinado (RN-TATCE-02).';
  end if;
  if exists (select 1 from public.final_reports where case_id = p_case and status in ('submitted', 'approved')) then
    return v_noun || ' não cabe com o relatório final enviado ou aprovado.';
  end if;
  if p_kind = 'amendment'
     and exists (select 1 from public.tce_terminations where case_id = p_case and status in ('submitted', 'approved')) then
    return 'Há uma rescisão em análise ou aprovada: o termo aditivo não pode seguir.';
  end if;
  if p_kind = 'termination'
     and exists (select 1 from public.tce_amendments where case_id = p_case and status in ('submitted', 'approved')) then
    return 'Há um termo aditivo em análise ou aprovado: a rescisão não pode seguir.';
  end if;
  return null;
end;
$$;

create function public.tce_amendments_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.amendment_transition', true), '') = 'on';
  v_case       public.internship_cases;
  v_tce        public.tce_documents;
  v_blocker    text;
begin
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'Termo aditivo novo começa como rascunho.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and not v_transition then
    if new.case_id is distinct from old.case_id or new.sequence is distinct from old.sequence then
      raise exception 'O processo do termo aditivo não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception 'O status do termo aditivo muda pelo envio para análise e pela decisão do coordenador.' using errcode = '42501';
    end if;
    if old.status not in ('draft', 'changes_requested') then
      raise exception 'Termo aditivo % não pode ser alterado — o coordenador de estágio pode pedir correção.',
        case old.status when 'submitted' then 'em análise' when 'approved' then 'aprovado' else 'assinado' end
        using errcode = '42501';
    end if;
  end if;
  if v_transition then
    return new;
  end if;

  select * into v_case from public.internship_cases where id = new.case_id;
  select * into v_tce from public.tce_documents where case_id = new.case_id;
  if tg_op = 'INSERT' then
    v_blocker := public.tce_change_blocker(new.case_id, 'amendment');
    if v_blocker is not null then
      raise exception '%', v_blocker using errcode = '23514';
    end if;
    new.sequence := coalesce((select max(sequence) from public.tce_amendments where case_id = new.case_id), 0) + 1;
  end if;

  new.insurance_policy_number := nullif(btrim(coalesce(new.insurance_policy_number, '')), '');
  new.insurance_company := nullif(btrim(coalesce(new.insurance_company, '')), '');
  new.new_start_date := public.case_effective_end(new.case_id) + 1;

  -- RN-TCE-04: até 2 anos na mesma concedente, contados do início do TCE.
  if new.new_end_date is not null and new.new_end_date > (v_tce.start_date + interval '2 years')::date
     and not v_case.is_pcd_exception then
    raise exception 'O estágio não pode passar de 2 anos na mesma concedente (RN-TCE-04): o término vai até %.',
      to_char((v_tce.start_date + interval '2 years')::date, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  if v_tce.annex_type = 'C' and new.corrected_stipend is not null then
    raise exception 'Estágio sem remuneração (Anexo C) não tem bolsa a retificar.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create function public.tce_terminations_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.termination_transition', true), '') = 'on';
  v_tce        public.tce_documents;
  v_end        date;
  v_blocker    text;
begin
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'Rescisão nova começa como rascunho.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and not v_transition then
    if new.case_id is distinct from old.case_id then
      raise exception 'O processo da rescisão não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception 'O status da rescisão muda pelo envio para análise e pela decisão do coordenador.' using errcode = '42501';
    end if;
    if old.status not in ('draft', 'changes_requested') then
      raise exception 'Rescisão % não pode ser alterada — o coordenador de estágio pode pedir correção.',
        case old.status when 'submitted' then 'em análise' when 'approved' then 'aprovada' else 'assinada' end
        using errcode = '42501';
    end if;
  end if;
  if v_transition then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_blocker := public.tce_change_blocker(new.case_id, 'termination');
    if v_blocker is not null then
      raise exception '%', v_blocker using errcode = '23514';
    end if;
  end if;

  if new.termination_date is not null then
    select * into v_tce from public.tce_documents where case_id = new.case_id;
    v_end := public.case_effective_end(new.case_id);
    if new.termination_date < v_tce.start_date then
      raise exception 'A rescisão não pode ser anterior ao início da vigência (%).', to_char(v_tce.start_date, 'DD/MM/YYYY')
        using errcode = '23514';
    end if;
    if new.termination_date >= v_end then
      raise exception 'A vigência termina em %: rescisão é para encerrar antes disso. No término previsto, o estágio segue para o relatório final.',
        to_char(v_end, 'DD/MM/YYYY') using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger tce_amendments_guard before insert or update on public.tce_amendments
  for each row execute function public.tce_amendments_guard();
create trigger tce_terminations_guard before insert or update on public.tce_terminations
  for each row execute function public.tce_terminations_guard();
create trigger tce_amendments_touch before update on public.tce_amendments
  for each row execute function public.touch_updated_at();
create trigger tce_terminations_touch before update on public.tce_terminations
  for each row execute function public.touch_updated_at();
-- Processo encerrado ou rescindido: nada muda (só a marcação de impressão).
create trigger a_closed_case_lock before insert or update on public.tce_amendments
  for each row execute function public.closed_case_documents_lock();
create trigger a_closed_case_lock before insert or update on public.tce_terminations
  for each row execute function public.closed_case_documents_lock();

-- O que falta para enviar (mesmos rótulos de amendmentMissing / terminationMissing no front).
create function public.tce_amendment_pending(p_amendment public.tce_amendments, p_student jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v text[] := '{}';
begin
  if p_amendment.new_end_date is null then v := v || 'Novo término da vigência'::text; end if;
  if p_student is null then
    v := v || 'Cadastro do aluno (planilha da secretaria)'::text;
  elsif coalesce(p_student ->> 'cpf', '') ~ '^\s*$' then
    v := v || 'CPF do aluno (cadastro da secretaria)'::text;
  end if;
  return v;
end;
$$;

create function public.tce_termination_pending(p_termination public.tce_terminations, p_student jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v text[] := '{}';
begin
  if p_termination.termination_date is null then v := v || 'Data da rescisão'::text; end if;
  if p_termination.reason is null then v := v || 'Motivo da rescisão'::text; end if;
  if p_student is null then
    v := v || 'Cadastro do aluno (planilha da secretaria)'::text;
  elsif coalesce(p_student ->> 'rg', '') ~ '^\s*$' then
    v := v || 'RG do aluno (cadastro da secretaria)'::text;
  end if;
  return v;
end;
$$;

-- Dados comuns dos dois documentos: TCE assinado (cópia aprovada) e assinantes da Fatec.
create function public.tce_change_context(p_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tce  public.tce_documents;
  v_inst public.institution_settings;
begin
  select * into v_tce from public.tce_documents where case_id = p_case;
  select * into v_inst from public.institution_settings;
  if not found then
    raise exception 'Os dados da Fatec para o bloco de assinatura não estão configurados — avise a coordenação de estágio.'
      using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'company', v_tce.company_snapshot,
    'tce', jsonb_build_object(
      'annex_type', v_tce.annex_type, 'company_tax_id_type', v_tce.company_tax_id_type,
      'start_date', v_tce.start_date, 'end_date', v_tce.end_date, 'signed_on', v_tce.signed_on,
      'monthly_stipend', v_tce.monthly_stipend),
    'effective_end', public.case_effective_end(p_case),
    'institution', jsonb_build_object(
      'unit_coordinator_name', v_inst.unit_coordinator_name,
      'signature_place', v_inst.signature_place));
end;
$$;

create function public.tce_amendment_payload(p_amendment public.tce_amendments)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student jsonb := case when p_amendment.status in ('draft', 'changes_requested')
                          then public.tce_student_data(p_amendment.case_id) else p_amendment.student_snapshot end;
begin
  return public.tce_change_context(p_amendment.case_id) || jsonb_build_object(
    'status', p_amendment.status,
    'student', v_student,
    'amendment', to_jsonb(p_amendment) - 'student_snapshot' - 'created_at' - 'updated_at',
    'pending', to_jsonb(public.tce_amendment_pending(p_amendment, v_student)));
end;
$$;

create function public.tce_termination_payload(p_termination public.tce_terminations)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student jsonb := case when p_termination.status in ('draft', 'changes_requested')
                          then public.tce_student_data(p_termination.case_id) else p_termination.student_snapshot end;
begin
  return public.tce_change_context(p_termination.case_id) || jsonb_build_object(
    'status', p_termination.status,
    'student', v_student,
    'termination', to_jsonb(p_termination) - 'student_snapshot' - 'created_at' - 'updated_at',
    'pending', to_jsonb(public.tce_termination_pending(p_termination, v_student)));
end;
$$;

create function public.tce_amendment_transition(p_amendment public.tce_amendments, p_to text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.amendment_transition', 'on', true);
  update public.tce_amendments set status = p_to where id = p_amendment.id;
  perform set_config('app.amendment_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_amendment.case_id, 'tce_amendments', p_amendment.id, p_amendment.status, p_to, p_reason, auth.uid());
end;
$$;

create function public.tce_termination_transition(p_termination public.tce_terminations, p_to text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.termination_transition', 'on', true);
  update public.tce_terminations set status = p_to where id = p_termination.id;
  perform set_config('app.termination_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_termination.case_id, 'tce_terminations', p_termination.id, p_termination.status, p_to, p_reason, auth.uid());
end;
$$;

-- O aditivo é firmado durante a vigência em vigor (prorrogar um TCE já vencido não cabe).
create function public.tce_amendment_assert_in_time(p_amendment public.tce_amendments)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_end date := public.case_effective_end(p_amendment.case_id);
begin
  if public.sp_today() > v_end then
    raise exception 'A vigência terminou em %: o termo aditivo precisa ser assinado antes do término. Procure a coordenação de estágio.',
      to_char(v_end, 'DD/MM/YYYY') using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.case_effective_end(uuid), public.tce_change_blocker(uuid, text),
  public.tce_amendments_guard(), public.tce_terminations_guard(),
  public.tce_amendment_pending(public.tce_amendments, jsonb), public.tce_termination_pending(public.tce_terminations, jsonb),
  public.tce_change_context(uuid), public.tce_amendment_payload(public.tce_amendments),
  public.tce_termination_payload(public.tce_terminations),
  public.tce_amendment_transition(public.tce_amendments, text, text),
  public.tce_termination_transition(public.tce_terminations, text, text),
  public.tce_amendment_assert_in_time(public.tce_amendments)
  from public, anon, authenticated;

------------------------------------------------------------------------------
-- RLS e grants
------------------------------------------------------------------------------
alter table public.tce_amendments enable row level security;
alter table public.tce_terminations enable row level security;
revoke all on public.tce_amendments, public.tce_terminations from anon, authenticated;
grant select, delete on public.tce_amendments, public.tce_terminations to authenticated;
grant insert (case_id, new_end_date, insurance_policy_number, insurance_company, corrected_stipend, corrected_transport_aid)
  on public.tce_amendments to authenticated;
grant update (new_end_date, insurance_policy_number, insurance_company, corrected_stipend, corrected_transport_aid)
  on public.tce_amendments to authenticated;
grant insert (case_id, termination_date, reason) on public.tce_terminations to authenticated;
grant update (termination_date, reason) on public.tce_terminations to authenticated;

create policy tce_amendments_select on public.tce_amendments
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));
create policy tce_amendments_insert on public.tce_amendments
  for insert to authenticated
  with check (public.is_case_owner(case_id) and (select public.current_app_role()) = 'student');
create policy tce_amendments_update on public.tce_amendments
  for update to authenticated
  using (public.is_case_owner(case_id));
-- Rascunho nunca enviado pode ser descartado.
create policy tce_amendments_delete on public.tce_amendments
  for delete to authenticated
  using (public.is_case_owner(case_id) and status = 'draft' and submitted_at is null);

create policy tce_terminations_select on public.tce_terminations
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));
create policy tce_terminations_insert on public.tce_terminations
  for insert to authenticated
  with check (public.is_case_owner(case_id) and (select public.current_app_role()) = 'student');
create policy tce_terminations_update on public.tce_terminations
  for update to authenticated
  using (public.is_case_owner(case_id));
create policy tce_terminations_delete on public.tce_terminations
  for delete to authenticated
  using (public.is_case_owner(case_id) and status = 'draft' and submitted_at is null);

------------------------------------------------------------------------------
-- rpc: Termo Aditivo
------------------------------------------------------------------------------
create function public.tce_amendment_document_data(p_amendment uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_amendment public.tce_amendments;
begin
  select * into v_amendment from public.tce_amendments where id = p_amendment;
  if not found or not (public.is_case_owner(v_amendment.case_id) or public.is_case_coordinator(v_amendment.case_id)) then
    raise exception 'Termo aditivo não encontrado.' using errcode = '42501';
  end if;
  return public.tce_amendment_payload(v_amendment);
end;
$$;

create function public.submit_tce_amendment(p_amendment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amendment public.tce_amendments;
  v_student   jsonb;
  v_missing   text[];
  v_blocker   text;
begin
  select * into v_amendment from public.tce_amendments where id = p_amendment for update;
  if not found or not public.is_case_owner(v_amendment.case_id) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia o termo aditivo para análise.' using errcode = '42501';
  end if;
  if v_amendment.status not in ('draft', 'changes_requested') then
    raise exception 'Este termo aditivo já foi enviado para análise.' using errcode = '23514';
  end if;
  v_blocker := public.tce_change_blocker(v_amendment.case_id, 'amendment');
  if v_blocker is not null then
    raise exception '%', v_blocker using errcode = '23514';
  end if;
  v_student := public.tce_student_data(v_amendment.case_id);
  v_missing := public.tce_amendment_pending(v_amendment, v_student);
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o termo aditivo: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;
  perform public.tce_amendment_assert_in_time(v_amendment);

  perform set_config('app.amendment_transition', 'on', true);
  update public.tce_amendments set student_snapshot = v_student, submitted_at = now() where id = v_amendment.id;
  perform public.tce_amendment_transition(v_amendment, 'submitted', null);
end;
$$;

create function public.review_tce_amendment(p_amendment uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amendment public.tce_amendments;
  v_reason    text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_amendment from public.tce_amendments where id = p_amendment for update;
  if not found or not public.is_case_coordinator(v_amendment.case_id) then
    raise exception 'Só o coordenador de estágio do curso analisa o termo aditivo.' using errcode = '42501';
  end if;
  if p_decision = 'approve' then
    if v_amendment.status <> 'submitted' then
      raise exception 'Só um termo aditivo em análise pode ser aprovado.' using errcode = '23514';
    end if;
    perform public.tce_amendment_assert_in_time(v_amendment);
    perform set_config('app.amendment_transition', 'on', true);
    update public.tce_amendments set approved_at = now(), approved_by = auth.uid(), review_note = null where id = v_amendment.id;
    perform public.tce_amendment_transition(v_amendment, 'approved', v_reason);
  elsif p_decision = 'request_changes' then
    if v_amendment.status not in ('submitted', 'approved') then
      raise exception 'Só um termo aditivo em análise ou aprovado pode voltar para correção.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    perform set_config('app.amendment_transition', 'on', true);
    update public.tce_amendments set review_note = v_reason, approved_at = null, approved_by = null where id = v_amendment.id;
    perform public.tce_amendment_transition(v_amendment, 'changes_requested', v_reason);
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

-- Coordenador registra o aditivo assinado: a nova vigência passa a valer (RN-TATCE-03).
create function public.register_tce_amendment_signed(p_amendment uuid, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amendment public.tce_amendments;
  v_case      public.internship_cases;
  v_end       date;
begin
  select * into v_amendment from public.tce_amendments where id = p_amendment for update;
  if not found or not public.is_case_coordinator(v_amendment.case_id) then
    raise exception 'Só o coordenador de estágio do curso registra o termo aditivo assinado.' using errcode = '42501';
  end if;
  if v_amendment.status <> 'approved' then
    raise exception 'Só um termo aditivo aprovado pode ser registrado como assinado.' using errcode = '23514';
  end if;
  if p_signed_on is null or p_signed_on > public.sp_today() then
    raise exception 'Informe a data da assinatura (não pode ser futura).' using errcode = '23514';
  end if;
  if p_signed_on < (v_amendment.approved_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'A assinatura não pode ser anterior à aprovação do termo aditivo.' using errcode = '23514';
  end if;
  v_end := public.case_effective_end(v_amendment.case_id);
  if p_signed_on > v_end then
    raise exception 'Assinado depois do término da vigência (%): o aditivo precisa ser firmado durante a vigência.',
      to_char(v_end, 'DD/MM/YYYY') using errcode = '23514';
  end if;

  perform set_config('app.amendment_transition', 'on', true);
  update public.tce_amendments set signed_on = p_signed_on where id = v_amendment.id;
  perform public.tce_amendment_transition(v_amendment, 'signed', null);

  select * into v_case from public.internship_cases where id = v_amendment.case_id for update;
  update public.internship_cases
     set current_end_date = v_amendment.new_end_date, status = 'extended'
   where id = v_case.id;
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (v_case.id, 'internship_cases', v_case.id, v_case.status, 'extended',
          format('Termo aditivo nº %s assinado: vigência até %s', v_amendment.sequence, to_char(v_amendment.new_end_date, 'DD/MM/YYYY')),
          auth.uid());
end;
$$;

create function public.generate_tce_amendment(p_amendment uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amendment public.tce_amendments;
begin
  select * into v_amendment from public.tce_amendments where id = p_amendment for update;
  if not found or not (public.is_case_owner(v_amendment.case_id) or public.is_case_coordinator(v_amendment.case_id)) then
    raise exception 'Termo aditivo não encontrado.' using errcode = '42501';
  end if;
  if v_amendment.status not in ('approved', 'signed') then
    raise exception 'O termo aditivo só pode ser impresso depois de aprovado pelo coordenador de estágio.' using errcode = '23514';
  end if;
  if v_amendment.generated_at is null then
    perform set_config('app.amendment_transition', 'on', true);
    update public.tce_amendments set generated_at = now() where id = v_amendment.id returning * into v_amendment;
    perform set_config('app.amendment_transition', 'off', true);
  end if;
  return public.tce_amendment_payload(v_amendment);
end;
$$;

------------------------------------------------------------------------------
-- rpc: Rescisão
------------------------------------------------------------------------------
create function public.tce_termination_document_data(p_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_termination public.tce_terminations;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_termination from public.tce_terminations where case_id = p_case;
  if not found then
    raise exception 'Este processo não tem rescisão.' using errcode = 'P0002';
  end if;
  return public.tce_termination_payload(v_termination);
end;
$$;

create function public.submit_tce_termination(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_termination public.tce_terminations;
  v_student     jsonb;
  v_missing     text[];
  v_blocker     text;
begin
  if not public.is_case_owner(p_case) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia a rescisão para análise.' using errcode = '42501';
  end if;
  select * into v_termination from public.tce_terminations where case_id = p_case for update;
  if not found then
    raise exception 'Este processo não tem rescisão.' using errcode = 'P0002';
  end if;
  if v_termination.status not in ('draft', 'changes_requested') then
    raise exception 'Esta rescisão já foi enviada para análise.' using errcode = '23514';
  end if;
  v_blocker := public.tce_change_blocker(p_case, 'termination');
  if v_blocker is not null then
    raise exception '%', v_blocker using errcode = '23514';
  end if;
  v_student := public.tce_student_data(p_case);
  v_missing := public.tce_termination_pending(v_termination, v_student);
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar a rescisão: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;

  perform set_config('app.termination_transition', 'on', true);
  update public.tce_terminations set student_snapshot = v_student, submitted_at = now() where id = v_termination.id;
  perform public.tce_termination_transition(v_termination, 'submitted', null);
end;
$$;

create function public.review_tce_termination(p_case uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_termination public.tce_terminations;
  v_reason      text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso analisa a rescisão.' using errcode = '42501';
  end if;
  select * into v_termination from public.tce_terminations where case_id = p_case for update;
  if not found then
    raise exception 'Este processo não tem rescisão.' using errcode = 'P0002';
  end if;
  if p_decision = 'approve' then
    if v_termination.status <> 'submitted' then
      raise exception 'Só uma rescisão em análise pode ser aprovada.' using errcode = '23514';
    end if;
    perform set_config('app.termination_transition', 'on', true);
    update public.tce_terminations set approved_at = now(), approved_by = auth.uid(), review_note = null where id = v_termination.id;
    perform public.tce_termination_transition(v_termination, 'approved', v_reason);
  elsif p_decision = 'request_changes' then
    if v_termination.status not in ('submitted', 'approved') then
      raise exception 'Só uma rescisão em análise ou aprovada pode voltar para correção.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    perform set_config('app.termination_transition', 'on', true);
    update public.tce_terminations set review_note = v_reason, approved_at = null, approved_by = null where id = v_termination.id;
    perform public.tce_termination_transition(v_termination, 'changes_requested', v_reason);
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

-- Coordenador registra a rescisão assinada: o processo vai a "Rescindido" e fica
-- imutável (RN-RTCE-01: sem relatório final).
create function public.register_tce_termination_signed(p_case uuid, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_termination public.tce_terminations;
  v_case        public.internship_cases;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso registra a rescisão assinada.' using errcode = '42501';
  end if;
  select * into v_termination from public.tce_terminations where case_id = p_case for update;
  if not found or v_termination.status <> 'approved' then
    raise exception 'Só uma rescisão aprovada pode ser registrada como assinada.' using errcode = '23514';
  end if;
  if p_signed_on is null or p_signed_on > public.sp_today() then
    raise exception 'Informe a data da assinatura (não pode ser futura).' using errcode = '23514';
  end if;
  if p_signed_on < (v_termination.approved_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'A assinatura não pode ser anterior à aprovação da rescisão.' using errcode = '23514';
  end if;

  -- A rescisão muda antes do processo: depois, a trava de processo encerrado vale para tudo.
  perform set_config('app.termination_transition', 'on', true);
  update public.tce_terminations set signed_on = p_signed_on where id = v_termination.id;
  perform public.tce_termination_transition(v_termination, 'signed', null);

  select * into v_case from public.internship_cases where id = p_case for update;
  perform set_config('app.case_transition', 'on', true);
  update public.internship_cases set status = 'terminated_early', closed_at = now(), closed_by = auth.uid() where id = p_case;
  perform set_config('app.case_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_case, 'internship_cases', p_case, v_case.status, 'terminated_early',
          format('Rescisão assinada: estágio encerrado em %s', to_char(v_termination.termination_date, 'DD/MM/YYYY')),
          auth.uid());
end;
$$;

create function public.generate_tce_termination(p_case uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_termination public.tce_terminations;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_termination from public.tce_terminations where case_id = p_case for update;
  if not found then
    raise exception 'Este processo não tem rescisão.' using errcode = 'P0002';
  end if;
  if v_termination.status not in ('approved', 'signed') then
    raise exception 'A rescisão só pode ser impressa depois de aprovada pelo coordenador de estágio.' using errcode = '23514';
  end if;
  if v_termination.generated_at is null then
    perform set_config('app.termination_transition', 'on', true);
    update public.tce_terminations set generated_at = now() where id = v_termination.id returning * into v_termination;
    perform set_config('app.termination_transition', 'off', true);
  end if;
  return public.tce_termination_payload(v_termination);
end;
$$;

revoke all on function public.tce_amendment_document_data(uuid), public.submit_tce_amendment(uuid),
  public.review_tce_amendment(uuid, text, text), public.register_tce_amendment_signed(uuid, date),
  public.generate_tce_amendment(uuid), public.tce_termination_document_data(uuid), public.submit_tce_termination(uuid),
  public.review_tce_termination(uuid, text, text), public.register_tce_termination_signed(uuid, date),
  public.generate_tce_termination(uuid)
  from public, anon;
grant execute on function public.tce_amendment_document_data(uuid), public.submit_tce_amendment(uuid),
  public.review_tce_amendment(uuid, text, text), public.register_tce_amendment_signed(uuid, date),
  public.generate_tce_amendment(uuid), public.tce_termination_document_data(uuid), public.submit_tce_termination(uuid),
  public.review_tce_termination(uuid, text, text), public.register_tce_termination_signed(uuid, date),
  public.generate_tce_termination(uuid)
  to authenticated;
