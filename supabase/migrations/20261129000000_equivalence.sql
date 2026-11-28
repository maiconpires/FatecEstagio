-- T050–T054. Estágio por equivalência (spec §4; decisões em §8, "Equivalência",
-- 2026-11-29):
--
--   draft ──submit──▶ submitted ──review(decisão)──▶ decided ──register_signed──▶ signed
--     ▲                  │                              │
--     └ changes_requested ◀┴──── review(request_changes) ◀┘
--
-- - Vínculos: CLT, sócio/dono e MEI. O aluno informa cargo, admissão, período e de 2 a
--   20 atividades; o sistema gera a Declaração de Vínculo (modelo oficial) para a
--   empresa — ou o contador, no MEI — imprimir, assinar e reconhecer firma.
-- - Anexos (documents, kinds eq_*): o envio exige todos os do vínculo (RN-EQ-02
--   revista): CLT = declaração assinada + carteira de trabalho; sócio = declaração +
--   contrato social; MEI = declaração do contador + certificado MEI + contrato com a
--   tomadora. Registro de autônomo, recibo RPA e relatório final são opcionais. O "X"
--   dos 8 itens da ficha sai dos anexos enviados. Enviados, os anexos eq_* não são
--   apagados (o coordenador pede correção para liberar).
-- - RN-EQ-01: só o Coordenador de Estágio decide (total / parcial com horas restantes /
--   não equivalente com motivo) e marca o checklist de conferência (RN-DVE-02). Pode
--   refazer a decisão ou pedir correção até registrar a ficha assinada.
-- - A ficha sai com a decisão marcada; o Coordenador de Curso assina no papel. O
--   coordenador de estágio registra a ficha assinada entregue e o processo é encerrado
--   (completed; final_result approved para total/parcial, rejected para não equivalente).
-- - RN-EQ-03: horas restantes são só informativas; nada é aberto automaticamente.

------------------------------------------------------------------------------
-- Anexos da equivalência
------------------------------------------------------------------------------
alter table public.documents drop constraint documents_kind_check;
alter table public.documents
  add constraint documents_kind_check check (kind in (
    'tce_signed', 'pae_signed', 'insurance_copy', 'partial_report_signed', 'final_report_signed',
    'evaluation_signed', 'tatce_signed', 'rtce_signed', 'equivalence_proof', 'org_chart', 'other',
    'eq_declaration', 'eq_ctps', 'eq_social_contract', 'eq_mei_registration', 'eq_service_contract',
    'eq_autonomous_registration', 'eq_rpa_receipt', 'eq_final_report'));

-- Anexos exigidos no envio, por vínculo (spec §4.2).
create function public.equivalence_required_kinds(p_bond text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_bond
    when 'clt' then array['eq_declaration', 'eq_ctps']
    when 'partner_owner' then array['eq_declaration', 'eq_social_contract']
    when 'mei' then array['eq_declaration', 'eq_mei_registration', 'eq_service_contract']
    else array[]::text[]
  end
$$;

create function public.equivalence_kind_label(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'eq_declaration' then 'Declaração de vínculo assinada (digitalizada)'
    when 'eq_ctps' then 'Cópia do registro na Carteira de Trabalho'
    when 'eq_social_contract' then 'Cópia do Contrato Social com o seu nome'
    when 'eq_mei_registration' then 'Certificado de MEI'
    when 'eq_service_contract' then 'Contrato de prestação de serviços com a empresa tomadora'
    else p_kind
  end
$$;

------------------------------------------------------------------------------
-- equivalence_requests
------------------------------------------------------------------------------
create table public.equivalence_requests (
  id               uuid primary key default gen_random_uuid(),
  case_id          uuid not null unique references public.internship_cases (id),
  bond_type        text check (bond_type in ('clt', 'partner_owner', 'mei')),
  student_period   smallint check (student_period between 1 and 12),
  job_title        text,
  admission_date   date,
  period_start     date,
  period_end       date,
  activities       jsonb not null default '[]'
                   check (jsonb_typeof(activities) = 'array' and jsonb_array_length(activities) <= 20),
  declarant_name   text,   -- quem assina a declaração (responsável pela empresa ou contador do MEI)
  student_notes    text check (student_notes is null or char_length(student_notes) <= 2000),
  status           text not null default 'draft'
                   check (status in ('draft', 'submitted', 'changes_requested', 'decided', 'signed')),
  decision         text check (decision in ('full_equivalence', 'partial_equivalence', 'not_equivalent')),
  remaining_hours  integer check (remaining_hours > 0),
  decision_reason  text,
  verification     jsonb not null default '{}' check (jsonb_typeof(verification) = 'object'),  -- RN-DVE-02
  student_snapshot jsonb,
  submitted_at     timestamptz,
  review_note      text,
  decided_at       timestamptz,
  decided_by       uuid references public.profiles (id),
  signed_on        date,
  generated_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint equivalence_requests_period_order check (period_end is null or period_start is null or period_end >= period_start),
  constraint equivalence_requests_admission check (admission_date is null or period_start is null or admission_date <= period_start),
  constraint equivalence_requests_decision check (
    ((status in ('decided', 'signed')) = (decision is not null))
    and ((decision = 'partial_equivalence') = (remaining_hours is not null))
    and (decision is distinct from 'not_equivalent' or btrim(coalesce(decision_reason, '')) <> ''))
);

alter table public.review_events drop constraint review_events_subject_table_check;
alter table public.review_events
  add constraint review_events_subject_table_check
  check (subject_table in ('tce_documents', 'pae_documents', 'partial_reports', 'final_reports',
                           'performance_evaluations', 'internship_cases', 'tce_amendments', 'tce_terminations',
                           'equivalence_requests'));

create function public.equivalence_requests_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.equivalence_transition', true), '') = 'on';
  v_case       public.internship_cases;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Pedido de equivalência novo começa como rascunho.' using errcode = '42501';
    end if;
    select * into v_case from public.internship_cases where id = new.case_id;
    if v_case.modality is distinct from 'equivalence' or v_case.status <> 'open' then
      raise exception 'O pedido de equivalência só existe em processo de equivalência aberto.' using errcode = '23514';
    end if;
  elsif not v_transition then
    if new.case_id is distinct from old.case_id then
      raise exception 'O processo do pedido não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception 'O status do pedido muda pelo envio para análise e pela decisão do coordenador.' using errcode = '42501';
    end if;
    if old.status not in ('draft', 'changes_requested') then
      raise exception 'Pedido de equivalência % não pode ser alterado — o coordenador de estágio pode pedir correção.',
        case old.status when 'submitted' then 'em análise' when 'decided' then 'decidido' else 'encerrado' end
        using errcode = '42501';
    end if;
  end if;
  if v_transition then
    return new;
  end if;

  if new.admission_date is not null and new.admission_date > public.sp_today() then
    raise exception 'A data de admissão não pode ser futura.' using errcode = '23514';
  end if;
  if new.period_end is not null and new.period_end > public.sp_today() then
    raise exception 'O período das atividades não pode terminar depois de hoje.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger equivalence_requests_guard before insert or update on public.equivalence_requests
  for each row execute function public.equivalence_requests_guard();
create trigger equivalence_requests_touch before update on public.equivalence_requests
  for each row execute function public.touch_updated_at();
create trigger a_closed_case_lock before insert or update on public.equivalence_requests
  for each row execute function public.closed_case_documents_lock();
create trigger z_uppercase before insert or update on public.equivalence_requests
  for each row execute function public.uppercase_columns('job_title', 'declarant_name');

revoke all on function public.equivalence_requests_guard(), public.equivalence_required_kinds(text),
  public.equivalence_kind_label(text) from public, anon, authenticated;

alter table public.equivalence_requests enable row level security;
revoke all on public.equivalence_requests from anon, authenticated;
grant select, delete on public.equivalence_requests to authenticated;
grant insert (case_id, bond_type, student_period, job_title, admission_date, period_start, period_end, activities,
              declarant_name, student_notes)
  on public.equivalence_requests to authenticated;
grant update (bond_type, student_period, job_title, admission_date, period_start, period_end, activities,
              declarant_name, student_notes)
  on public.equivalence_requests to authenticated;

create policy equivalence_requests_select on public.equivalence_requests
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));
create policy equivalence_requests_insert on public.equivalence_requests
  for insert to authenticated
  with check (public.is_case_owner(case_id) and (select public.current_app_role()) = 'student');
create policy equivalence_requests_update on public.equivalence_requests
  for update to authenticated
  using (public.is_case_owner(case_id));
create policy equivalence_requests_delete on public.equivalence_requests
  for delete to authenticated
  using (public.is_case_owner(case_id) and status = 'draft' and submitted_at is null);

-- Mesma função de 20261128010000_form_adjustments: anexos da equivalência também
-- ficam travados com o pedido enviado, decidido ou encerrado.
create or replace function public.document_locked(p_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.final_reports f
     where f.org_chart_document_id = p_document and f.status not in ('draft', 'changes_requested'))
  or exists (
    select 1 from public.documents d
      join public.tce_documents t on t.case_id = d.case_id
     where d.id = p_document and d.kind = 'insurance_copy' and t.status not in ('draft', 'changes_requested'))
  or exists (
    select 1 from public.documents d
      join public.equivalence_requests e on e.case_id = d.case_id
     where d.id = p_document and d.kind like 'eq\_%' and e.status not in ('draft', 'changes_requested'))
$$;

------------------------------------------------------------------------------
-- Funções internas
------------------------------------------------------------------------------

-- O que falta para gerar a declaração (mesmos rótulos de declarationMissing no front).
create function public.equivalence_declaration_pending(p_req public.equivalence_requests, p_student jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v      text[] := '{}';
  blank  constant text := '^\s*$';
  v_item jsonb;
  v_idx  integer := 0;
begin
  if p_req.bond_type is null then v := v || 'Tipo de vínculo'::text; end if;
  if coalesce(p_req.job_title, '') ~ blank then v := v || 'Cargo ou função'::text; end if;
  if p_req.admission_date is null then v := v || 'Data de admissão (ou de início do vínculo)'::text; end if;
  if p_req.period_start is null or p_req.period_end is null then v := v || 'Período das atividades (início e fim)'::text; end if;
  if coalesce(p_req.declarant_name, '') ~ blank then v := v || 'Nome de quem assina a declaração'::text; end if;
  if jsonb_array_length(p_req.activities) < 2 then v := v || 'Ao menos 2 atividades'::text; end if;
  for v_item in select * from jsonb_array_elements(p_req.activities)
  loop
    v_idx := v_idx + 1;
    if jsonb_typeof(v_item) <> 'string' or (v_item #>> '{}') ~ blank then
      v := v || format('Atividade %s: descreva a atividade', v_idx);
    end if;
  end loop;
  if p_student is null then
    v := v || 'Cadastro do aluno (planilha da secretaria)'::text;
  elsif coalesce(p_student ->> 'rg', '') ~ blank then
    v := v || 'RG do aluno (cadastro da secretaria)'::text;
  end if;
  return v;
end;
$$;

-- Tipos de anexo presentes no processo.
create function public.equivalence_attached_kinds(p_case uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct kind order by kind), '{}') from public.documents where case_id = p_case and kind like 'eq\_%'
$$;

-- O que falta para enviar: declaração, semestre e os anexos exigidos pelo vínculo.
create function public.equivalence_pending(p_req public.equivalence_requests, p_student jsonb)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v        text[] := public.equivalence_declaration_pending(p_req, p_student);
  v_kinds  text[] := public.equivalence_attached_kinds(p_req.case_id);
  v_kind   text;
begin
  if p_req.student_period is null then v := v || 'Semestre ou ano que você está cursando'::text; end if;
  if p_student is not null and coalesce(p_student ->> 'course', '') ~ '^\s*$' then
    v := v || 'Curso do aluno (cadastro da secretaria)'::text;
  end if;
  foreach v_kind in array public.equivalence_required_kinds(p_req.bond_type)
  loop
    if not v_kind = any (v_kinds) then
      v := v || ('Anexo: ' || public.equivalence_kind_label(v_kind));
    end if;
  end loop;
  return v;
end;
$$;

create function public.equivalence_payload(p_req public.equivalence_requests)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student jsonb := case when p_req.status in ('draft', 'changes_requested')
                          then public.tce_student_data(p_req.case_id) else p_req.student_snapshot end;
  v_place   text;
begin
  select signature_place into v_place from public.institution_settings;
  return jsonb_build_object(
    'status', p_req.status,
    'student', v_student,
    'period_kind', (public.course_rule(v_student ->> 'course')).period_kind,
    'request', to_jsonb(p_req) - 'student_snapshot' - 'created_at' - 'updated_at',
    'attached_kinds', to_jsonb(public.equivalence_attached_kinds(p_req.case_id)),
    'required_kinds', to_jsonb(public.equivalence_required_kinds(p_req.bond_type)),
    'signature_place', coalesce(v_place, 'Mococa/SP'),
    'declaration_pending', to_jsonb(public.equivalence_declaration_pending(p_req, v_student)),
    'pending', to_jsonb(public.equivalence_pending(p_req, v_student)));
end;
$$;

create function public.equivalence_transition(p_req public.equivalence_requests, p_to text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.equivalence_transition', 'on', true);
  update public.equivalence_requests set status = p_to where id = p_req.id;
  perform set_config('app.equivalence_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_req.case_id, 'equivalence_requests', p_req.id, p_req.status, p_to, p_reason, auth.uid());
end;
$$;

revoke all on function public.equivalence_declaration_pending(public.equivalence_requests, jsonb),
  public.equivalence_attached_kinds(uuid), public.equivalence_pending(public.equivalence_requests, jsonb),
  public.equivalence_payload(public.equivalence_requests),
  public.equivalence_transition(public.equivalence_requests, text, text)
  from public, anon, authenticated;

------------------------------------------------------------------------------
-- rpc
------------------------------------------------------------------------------
create function public.equivalence_document_data(p_case uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.equivalence_requests;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case;
  if not found then
    raise exception 'Este processo ainda não tem pedido de equivalência.' using errcode = 'P0002';
  end if;
  return public.equivalence_payload(v_req);
end;
$$;

create function public.submit_equivalence(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req     public.equivalence_requests;
  v_student jsonb;
  v_missing text[];
begin
  if not public.is_case_owner(p_case) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia o pedido de equivalência.' using errcode = '42501';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem pedido de equivalência.' using errcode = 'P0002';
  end if;
  if v_req.status not in ('draft', 'changes_requested') then
    raise exception 'Este pedido já foi enviado para análise.' using errcode = '23514';
  end if;
  v_student := public.tce_student_data(p_case);
  v_missing := public.equivalence_pending(v_req, v_student);
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o pedido: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;

  perform set_config('app.equivalence_transition', 'on', true);
  update public.equivalence_requests set student_snapshot = v_student, submitted_at = now() where id = v_req.id;
  perform public.equivalence_transition(v_req, 'submitted', null);
end;
$$;

-- Coordenador decide (full_equivalence | partial_equivalence | not_equivalent), com o
-- checklist de conferência (RN-DVE-02), ou pede correção (request_changes, motivo).
create function public.review_equivalence(p_case uuid, p_decision text, p_remaining_hours integer default null,
                                          p_reason text default null, p_verification jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req    public.equivalence_requests;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso decide a equivalência (RN-EQ-01).' using errcode = '42501';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem pedido de equivalência.' using errcode = 'P0002';
  end if;
  if v_req.status not in ('submitted', 'decided') then
    raise exception 'Só um pedido em análise ou já decidido (antes da ficha assinada) pode ser decidido ou reaberto.'
      using errcode = '23514';
  end if;

  if p_decision in ('full_equivalence', 'partial_equivalence', 'not_equivalent') then
    if p_decision = 'partial_equivalence' and coalesce(p_remaining_hours, 0) <= 0 then
      raise exception 'Informe as horas que o aluno ainda precisa cumprir.' using errcode = '23514';
    end if;
    if p_decision = 'not_equivalent' and v_reason is null then
      raise exception 'Informe o motivo da não equivalência.' using errcode = '23514';
    end if;
    perform set_config('app.equivalence_transition', 'on', true);
    update public.equivalence_requests
       set decision = p_decision,
           remaining_hours = case when p_decision = 'partial_equivalence' then p_remaining_hours end,
           decision_reason = case when p_decision = 'not_equivalent' then v_reason end,
           verification = coalesce(p_verification, '{}'::jsonb),
           decided_at = now(), decided_by = auth.uid(), review_note = null,
           status = 'decided'
     where id = v_req.id;
    perform set_config('app.equivalence_transition', 'off', true);
    insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
    values (p_case, 'equivalence_requests', v_req.id, v_req.status, 'decided',
            case p_decision
              when 'full_equivalence' then 'Equivalente integralmente'
              when 'partial_equivalence' then format('Equivalente parcialmente: %s horas a cumprir', p_remaining_hours)
              else 'Não equivalente: ' || v_reason end,
            auth.uid());
  elsif p_decision = 'request_changes' then
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    perform set_config('app.equivalence_transition', 'on', true);
    update public.equivalence_requests
       set review_note = v_reason, decision = null, remaining_hours = null, decision_reason = null,
           decided_at = null, decided_by = null, status = 'changes_requested'
     where id = v_req.id;
    perform set_config('app.equivalence_transition', 'off', true);
    insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
    values (p_case, 'equivalence_requests', v_req.id, v_req.status, 'changes_requested', v_reason, auth.uid());
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

-- Ficha assinada pelo Coordenador de Curso entregue: o processo é encerrado.
create function public.register_equivalence_signed(p_case uuid, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req  public.equivalence_requests;
  v_case public.internship_cases;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso registra a ficha assinada.' using errcode = '42501';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found or v_req.status <> 'decided' then
    raise exception 'Só um pedido decidido pode ter a ficha assinada registrada.' using errcode = '23514';
  end if;
  if p_signed_on is null or p_signed_on > public.sp_today() then
    raise exception 'Informe a data da assinatura (não pode ser futura).' using errcode = '23514';
  end if;
  if p_signed_on < (v_req.decided_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'A assinatura não pode ser anterior à decisão.' using errcode = '23514';
  end if;

  perform set_config('app.equivalence_transition', 'on', true);
  update public.equivalence_requests set signed_on = p_signed_on where id = v_req.id;
  perform public.equivalence_transition(v_req, 'signed', null);

  select * into v_case from public.internship_cases where id = p_case for update;
  perform set_config('app.case_transition', 'on', true);
  update public.internship_cases
     set status = 'completed',
         final_result = case when v_req.decision = 'not_equivalent' then 'rejected' else 'approved' end,
         final_reason = case v_req.decision
                          when 'partial_equivalence' then format('Equivalência parcial: %s horas a cumprir (RN-EQ-03)', v_req.remaining_hours)
                          when 'not_equivalent' then v_req.decision_reason end,
         closed_at = now(), closed_by = auth.uid()
   where id = p_case;
  perform set_config('app.case_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_case, 'internship_cases', p_case, v_case.status, 'completed', 'Ficha de equivalência assinada entregue', auth.uid());
end;
$$;

-- Ficha para impressão: só depois da decisão. Marca a 1ª impressão.
create function public.generate_equivalence(p_case uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.equivalence_requests;
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found or v_req.status not in ('decided', 'signed') then
    raise exception 'A ficha só pode ser impressa depois da decisão do coordenador de estágio.' using errcode = '23514';
  end if;
  if v_req.generated_at is null then
    perform set_config('app.equivalence_transition', 'on', true);
    update public.equivalence_requests set generated_at = now() where id = v_req.id returning * into v_req;
    perform set_config('app.equivalence_transition', 'off', true);
  end if;
  return public.equivalence_payload(v_req);
end;
$$;

revoke all on function public.equivalence_document_data(uuid), public.submit_equivalence(uuid),
  public.review_equivalence(uuid, text, integer, text, jsonb), public.register_equivalence_signed(uuid, date),
  public.generate_equivalence(uuid)
  from public, anon;
grant execute on function public.equivalence_document_data(uuid), public.submit_equivalence(uuid),
  public.review_equivalence(uuid, text, integer, text, jsonb), public.register_equivalence_signed(uuid, date),
  public.generate_equivalence(uuid)
  to authenticated;
