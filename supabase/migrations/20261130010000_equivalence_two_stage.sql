-- Equivalência em duas análises (spec §8, "Equivalência — duas análises", 2026-11-30):
--
--   draft ─submit─▶ submitted ─pre_approve─▶ pre_approved ─received─▶ received ─parecer─▶ decided ─signed─▶ signed
--     ▲  (pré-análise)  │                        │   (aguarda protocolo)  ▲  │ (análise final)   │
--     └ changes_requested ◀── request_changes ───┴────────────────────────┼──┴───────────────────┘
--                                                                         │  return_documents (devolutiva)
--                                                            returned ────┘  (aguarda novo protocolo)
--
-- - Pré-análise: o aluno envia os dados (vínculo, declaração, atividades) e os anexos do
--   vínculo em cópia simples, ainda sem assinatura, carimbo ou autenticação. A
--   declaração não é mais exigida no envio — é o próprio sistema que a gera.
-- - O coordenador de estágio aprova a prévia (não é o parecer) ou pede correção dos dados.
-- - Prévia aprovada: o aluno imprime no papel timbrado, colhe assinaturas, reconhece
--   firma, autentica os anexos e protocola na Secretaria. O upload dos digitalizados é
--   opcional (os anexos continuam liberados com o processo aberto).
-- - O coordenador sinaliza que pegou os documentos na Secretaria (data): análise final.
--   Ali marca a conferência (RN-DVE-02) e os itens da ficha entregues no papel
--   (delivered_kinds, pré-marcados com a declaração, os anexos exigidos e os enviados).
-- - Análise final: parecer (total / parcial / não equivalente) ou devolutiva com as
--   correções dos documentos (returned): o aluno corrige e protocola de novo, e o
--   coordenador registra o novo recebimento. Correção nos dados volta para
--   changes_requested e exige nova pré-análise e nova entrega.
-- - Depois do parecer, sem mudança: ficha com a decisão, assinada pelo Coordenador de
--   Curso, e o registro da ficha assinada encerra o processo.

------------------------------------------------------------------------------
-- Colunas e status
------------------------------------------------------------------------------
alter table public.equivalence_requests drop constraint equivalence_requests_status_check;
alter table public.equivalence_requests
  add constraint equivalence_requests_status_check
  check (status in ('draft', 'submitted', 'changes_requested', 'pre_approved', 'received', 'returned', 'decided', 'signed'));

alter table public.equivalence_requests
  add column pre_approved_at timestamptz,
  add column pre_approved_by uuid references public.profiles (id),
  add column received_on     date,   -- último recebimento dos documentos protocolados
  add column delivered_kinds text[]  -- itens da ficha entregues no papel (marcados pelo coordenador)
    check (delivered_kinds is null or delivered_kinds <@ array[
      'eq_ctps', 'eq_social_contract', 'eq_declaration', 'eq_mei_registration', 'eq_service_contract',
      'eq_autonomous_registration', 'eq_rpa_receipt', 'eq_final_report']::text[]);

-- Anexos exigidos na pré-análise: os do vínculo, sem a declaração (o sistema a gera e
-- ela é entregue assinada no papel).
create or replace function public.equivalence_required_kinds(p_bond text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_bond
    when 'clt' then array['eq_ctps']
    when 'partner_owner' then array['eq_social_contract']
    when 'mei' then array['eq_mei_registration', 'eq_service_contract']
    else array[]::text[]
  end
$$;

-- Mesma guarda de 20261129000000_equivalence, com as mensagens dos novos status.
create or replace function public.equivalence_requests_guard()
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
        case old.status
          when 'submitted' then 'em análise'
          when 'pre_approved' then 'com a prévia aprovada'
          when 'received' then 'em análise final'
          when 'returned' then 'devolvido para nova entrega'
          when 'decided' then 'decidido'
          else 'encerrado' end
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

------------------------------------------------------------------------------
-- rpc
------------------------------------------------------------------------------

-- Coordenador: pre_approve (pré-análise) | full_equivalence | partial_equivalence |
-- not_equivalent (parecer, após o recebimento) | return_documents (devolutiva dos
-- documentos físicos, motivo) | request_changes (correção dos dados, motivo).
create or replace function public.review_equivalence(p_case uuid, p_decision text, p_remaining_hours integer default null,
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
  if v_req.status = 'signed' then
    raise exception 'Ficha assinada registrada: o processo está encerrado e a decisão não muda mais.' using errcode = '23514';
  end if;

  if p_decision = 'pre_approve' then
    if v_req.status <> 'submitted' then
      raise exception 'Só um pedido em pré-análise pode ter a prévia aprovada.' using errcode = '23514';
    end if;
    perform set_config('app.equivalence_transition', 'on', true);
    update public.equivalence_requests
       set pre_approved_at = now(), pre_approved_by = auth.uid(), review_note = null
     where id = v_req.id;
    perform public.equivalence_transition(v_req, 'pre_approved',
      'Prévia aprovada: imprimir, assinar, reconhecer firma, autenticar e protocolar na Secretaria');

  elsif p_decision in ('full_equivalence', 'partial_equivalence', 'not_equivalent') then
    if v_req.status not in ('received', 'decided') then
      raise exception 'O parecer só é dado depois de registrar o recebimento dos documentos protocolados na Secretaria.'
        using errcode = '23514';
    end if;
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
           verification = coalesce(p_verification, verification),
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

  elsif p_decision = 'return_documents' then
    if v_req.status not in ('received', 'decided') then
      raise exception 'A devolutiva dos documentos só é dada depois de receber os documentos protocolados.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o que precisa ser corrigido nos documentos.' using errcode = '23514';
    end if;
    perform set_config('app.equivalence_transition', 'on', true);
    update public.equivalence_requests
       set review_note = v_reason, decision = null, remaining_hours = null, decision_reason = null,
           decided_at = null, decided_by = null, status = 'returned'
     where id = v_req.id;
    perform set_config('app.equivalence_transition', 'off', true);
    insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
    values (p_case, 'equivalence_requests', v_req.id, v_req.status, 'returned', v_reason, auth.uid());

  elsif p_decision = 'request_changes' then
    if v_req.status not in ('submitted', 'pre_approved', 'received', 'returned', 'decided') then
      raise exception 'Só um pedido enviado (antes da ficha assinada) volta para correção dos dados.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    -- Dados novos: nova pré-análise e nova entrega no papel.
    perform set_config('app.equivalence_transition', 'on', true);
    update public.equivalence_requests
       set review_note = v_reason, decision = null, remaining_hours = null, decision_reason = null,
           decided_at = null, decided_by = null, pre_approved_at = null, pre_approved_by = null,
           received_on = null, delivered_kinds = null, status = 'changes_requested'
     where id = v_req.id;
    perform set_config('app.equivalence_transition', 'off', true);
    insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
    values (p_case, 'equivalence_requests', v_req.id, v_req.status, 'changes_requested', v_reason, auth.uid());

  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

-- O coordenador sinaliza que pegou na Secretaria os documentos protocolados.
create function public.register_equivalence_received(p_case uuid, p_received_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.equivalence_requests;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso registra o recebimento dos documentos.' using errcode = '42501';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found or v_req.status not in ('pre_approved', 'returned') then
    raise exception 'Só um pedido com a prévia aprovada (ou devolvido para nova entrega) tem o recebimento registrado.'
      using errcode = '23514';
  end if;
  if p_received_on is null or p_received_on > public.sp_today() then
    raise exception 'Informe a data do recebimento (não pode ser futura).' using errcode = '23514';
  end if;
  if p_received_on < (v_req.pre_approved_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'O recebimento não pode ser anterior à aprovação da prévia.' using errcode = '23514';
  end if;

  perform set_config('app.equivalence_transition', 'on', true);
  update public.equivalence_requests
     set received_on = p_received_on, review_note = null,
         delivered_kinds = coalesce(delivered_kinds, (
           select array_agg(distinct k order by k)
             from unnest(array['eq_declaration']
                         || public.equivalence_required_kinds(v_req.bond_type)
                         || public.equivalence_attached_kinds(p_case)) k))
   where id = v_req.id;
  perform public.equivalence_transition(v_req, 'received',
    format('Documentos protocolados recebidos da Secretaria em %s', to_char(p_received_on, 'DD/MM/YYYY')));
end;
$$;

-- Itens da ficha entregues no papel: gravados a cada marcação, na análise final.
create function public.set_equivalence_delivered(p_case uuid, p_kind text, p_checked boolean)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req   public.equivalence_requests;
  v_kinds text[];
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso marca os documentos entregues.' using errcode = '42501';
  end if;
  if p_kind is null or not p_kind = any (array[
      'eq_ctps', 'eq_social_contract', 'eq_declaration', 'eq_mei_registration', 'eq_service_contract',
      'eq_autonomous_registration', 'eq_rpa_receipt', 'eq_final_report']) then
    raise exception 'Item da ficha inválido.' using errcode = '22023';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found or v_req.status not in ('received', 'decided') then
    raise exception 'Os documentos entregues são marcados depois de registrar o recebimento (antes da ficha assinada).'
      using errcode = '23514';
  end if;

  v_kinds := coalesce(v_req.delivered_kinds, public.equivalence_attached_kinds(p_case));
  v_kinds := case when coalesce(p_checked, false)
                  then (select array_agg(distinct k order by k) from unnest(v_kinds || p_kind) k)
                  else array_remove(v_kinds, p_kind) end;
  perform set_config('app.equivalence_transition', 'on', true);
  update public.equivalence_requests set delivered_kinds = v_kinds where id = v_req.id;
  perform set_config('app.equivalence_transition', 'off', true);
  return v_kinds;
end;
$$;

-- Conferência (RN-DVE-02): agora só na análise final, sobre o papel recebido.
create or replace function public.set_equivalence_verification(p_case uuid, p_key text, p_checked boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req          public.equivalence_requests;
  v_verification jsonb;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso marca a conferência (RN-DVE-02).' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[a-z_]{1,40}$' then
    raise exception 'Item de conferência inválido.' using errcode = '22023';
  end if;
  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem pedido de equivalência.' using errcode = 'P0002';
  end if;
  if v_req.status not in ('received', 'decided') then
    raise exception 'A conferência é marcada depois de registrar o recebimento dos documentos (antes da ficha assinada).'
      using errcode = '23514';
  end if;

  perform set_config('app.equivalence_transition', 'on', true);
  update public.equivalence_requests
     set verification = case when coalesce(p_checked, false)
                             then verification || jsonb_build_object(p_key, true)
                             else verification - p_key end
   where id = v_req.id
  returning verification into v_verification;
  perform set_config('app.equivalence_transition', 'off', true);
  return v_verification;
end;
$$;

revoke all on function public.register_equivalence_received(uuid, date),
  public.set_equivalence_delivered(uuid, text, boolean) from public, anon;
grant execute on function public.register_equivalence_received(uuid, date),
  public.set_equivalence_delivered(uuid, text, boolean) to authenticated;
