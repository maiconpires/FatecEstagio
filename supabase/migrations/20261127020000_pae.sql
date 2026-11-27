-- T017 / T018. Plano de Atividades de Estágio (PAE, Anexo A1) — spec §3.2 e §8
-- ("PAE", 2026-11-27):
--
-- - O PAE só existe depois do TCE aprovado: concedente, horário, bolsa, vigência e os
--   dados do aluno vêm da cópia aprovada do TCE (não há o que divergir).
-- - Mesmo fluxo do TCE: draft → submitted → changes_requested | approved. Reabrir o TCE
--   devolve o PAE (em análise ou aprovado) para correção.
-- - RN-PAE-01 (T018): início válido = a data mais tardia entre a aprovação do PAE e o
--   início da vigência do TCE, gravada quando o PAE está aprovado e o TCE assinado.
-- - Semestre informado pelo aluno no PAE (o SIGA não traz). Período real de execução
--   sai em branco no documento, para preencher à mão.
-- - Cronograma: itens {activity, description, expected_result, period_start,
--   period_end}, períodos em meses "AAAA-MM", dentro da vigência do TCE.

------------------------------------------------------------------------------
-- pae_documents
------------------------------------------------------------------------------
create table public.pae_documents (
  id               uuid primary key default gen_random_uuid(),
  case_id          uuid not null unique references public.internship_cases (id),
  student_semester text,
  department       text,
  supervisor_name  text,
  supervisor_role  text,
  supervisor_phone text,
  supervisor_email text,
  plan_defined_on  date,
  schedule_items   jsonb not null default '[]'
                   check (jsonb_typeof(schedule_items) = 'array' and jsonb_array_length(schedule_items) <= 20),
  status           text not null default 'draft'
                   check (status in ('draft', 'submitted', 'changes_requested', 'approved')),
  submitted_at     timestamptz,
  review_note      text,
  approved_at      timestamptz,
  approved_by      uuid references public.profiles (id),
  generated_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.review_events drop constraint review_events_subject_table_check;
alter table public.review_events
  add constraint review_events_subject_table_check
  check (subject_table in ('tce_documents', 'pae_documents', 'internship_cases'));

-- PAE só com o TCE aprovado; status só por transição; conteúdo só em rascunho/correção.
create function public.pae_documents_guard()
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
    if not exists (select 1 from public.tce_documents t
                    where t.case_id = new.case_id and t.status in ('approved', 'signed')) then
      raise exception 'O PAE fica disponível depois que o TCE for aprovado pelo coordenador de estágio.'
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

create trigger pae_documents_guard
  before insert or update on public.pae_documents
  for each row execute function public.pae_documents_guard();

create trigger pae_documents_touch before update on public.pae_documents
  for each row execute function public.touch_updated_at();

alter table public.pae_documents enable row level security;
revoke all on public.pae_documents from anon, authenticated;
grant select on public.pae_documents to authenticated;
grant insert (case_id, student_semester, department, supervisor_name, supervisor_role, supervisor_phone,
              supervisor_email, plan_defined_on, schedule_items)
  on public.pae_documents to authenticated;
grant update (student_semester, department, supervisor_name, supervisor_role, supervisor_phone,
              supervisor_email, plan_defined_on, schedule_items)
  on public.pae_documents to authenticated;

create policy pae_documents_select on public.pae_documents
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));

create policy pae_documents_insert on public.pae_documents
  for insert to authenticated
  with check (public.is_case_owner(case_id) and (select public.current_app_role()) = 'student');

create policy pae_documents_update on public.pae_documents
  for update to authenticated
  using (public.is_case_owner(case_id));

------------------------------------------------------------------------------
-- Funções internas
------------------------------------------------------------------------------

-- O que falta para enviar o PAE (mesmos rótulos de paeMissing no front).
create function public.pae_pending(p_pae public.pae_documents, p_tce public.tce_documents)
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
  if coalesce(p_pae.student_semester, '') ~ blank then v := v || 'Semestre que você está cursando'::text; end if;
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
    elsif v_item ->> 'period_start' < v_first or v_item ->> 'period_end' > v_last then
      v := v || format('Atividade %s: período fora da vigência do TCE', v_idx);
    end if;
  end loop;
  return v;
end;
$$;

create function public.pae_transition(p_pae public.pae_documents, p_to text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.pae_transition', 'on', true);
  update public.pae_documents set status = p_to where id = p_pae.id;
  perform set_config('app.pae_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_pae.case_id, 'pae_documents', p_pae.id, p_pae.status, p_to, p_reason, auth.uid());
end;
$$;

-- RN-PAE-01 (T018): início válido = mais tardia entre a aprovação do PAE e o início da
-- vigência; só com o PAE aprovado e o TCE assinado (senão, nulo).
create function public.case_refresh_valid_start(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_valid date;
begin
  select greatest((p.approved_at at time zone 'America/Sao_Paulo')::date, t.start_date)
    into v_valid
    from public.tce_documents t
    join public.pae_documents p on p.case_id = t.case_id
   where t.case_id = p_case and t.status = 'signed' and p.status = 'approved';
  update public.internship_cases set valid_start_date = v_valid
   where id = p_case and valid_start_date is distinct from v_valid;
end;
$$;

-- Dados do documento (formato que src/features/pae/paeDocument.ts espera).
create function public.pae_payload(p_pae public.pae_documents, p_tce public.tce_documents)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', p_pae.status,
    'is_mandatory', c.is_mandatory,
    'annex_type', p_tce.annex_type,
    'student', p_tce.student_snapshot,
    'company', p_tce.company_snapshot,
    'tce', to_jsonb(p_tce) - 'student_snapshot' - 'company_snapshot' - 'created_at' - 'updated_at',
    'pae', to_jsonb(p_pae) - 'created_at' - 'updated_at',
    'pending', to_jsonb(public.pae_pending(p_pae, p_tce)))
  from public.internship_cases c where c.id = p_pae.case_id
$$;

revoke all on function public.pae_documents_guard(), public.pae_pending(public.pae_documents, public.tce_documents),
  public.pae_transition(public.pae_documents, text, text), public.case_refresh_valid_start(uuid),
  public.pae_payload(public.pae_documents, public.tce_documents)
  from public, anon, authenticated;

------------------------------------------------------------------------------
-- rpc
------------------------------------------------------------------------------

-- Espelho do PAE (sem efeito colateral).
create function public.pae_document_data(p_case uuid)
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
  if v_tce.status not in ('approved', 'signed') then
    raise exception 'O TCE foi reaberto para correção: o PAE volta a valer quando o TCE for aprovado de novo.'
      using errcode = '23514';
  end if;
  return public.pae_payload(v_pae, v_tce);
end;
$$;

create function public.submit_pae(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pae     public.pae_documents;
  v_tce     public.tce_documents;
  v_missing text[];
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
  if v_tce.status not in ('approved', 'signed') then
    raise exception 'O PAE só pode ser enviado com o TCE aprovado.' using errcode = '23514';
  end if;
  v_missing := public.pae_pending(v_pae, v_tce);
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o PAE: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;

  perform set_config('app.pae_transition', 'on', true);
  update public.pae_documents set submitted_at = now() where id = v_pae.id;
  perform public.pae_transition(v_pae, 'submitted', null);
end;
$$;

create function public.review_pae(p_case uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pae    public.pae_documents;
  v_tce    public.tce_documents;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso analisa o PAE.' using errcode = '42501';
  end if;
  select * into v_pae from public.pae_documents where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem PAE.' using errcode = 'P0002';
  end if;

  if p_decision = 'approve' then
    if v_pae.status <> 'submitted' then
      raise exception 'Só um PAE em análise pode ser aprovado.' using errcode = '23514';
    end if;
    select * into v_tce from public.tce_documents where case_id = p_case;
    if v_tce.status not in ('approved', 'signed') then
      raise exception 'O PAE só pode ser aprovado com o TCE aprovado.' using errcode = '23514';
    end if;
    perform set_config('app.pae_transition', 'on', true);
    update public.pae_documents set approved_at = now(), approved_by = auth.uid(), review_note = null
     where id = v_pae.id;
    perform public.pae_transition(v_pae, 'approved', v_reason);
  elsif p_decision = 'request_changes' then
    if v_pae.status not in ('submitted', 'approved') then
      raise exception 'Só um PAE em análise ou aprovado pode voltar para correção.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    perform set_config('app.pae_transition', 'on', true);
    update public.pae_documents set review_note = v_reason, approved_at = null, approved_by = null
     where id = v_pae.id;
    perform public.pae_transition(v_pae, 'changes_requested', v_reason);
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;

  perform public.case_refresh_valid_start(p_case);
end;
$$;

-- Documento para impressão: só com o PAE aprovado. Marca a 1ª impressão.
create function public.generate_pae(p_case uuid)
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

revoke all on function public.pae_document_data(uuid), public.submit_pae(uuid), public.review_pae(uuid, text, text),
  public.generate_pae(uuid) from public, anon;
grant execute on function public.pae_document_data(uuid), public.submit_pae(uuid), public.review_pae(uuid, text, text),
  public.generate_pae(uuid) to authenticated;

------------------------------------------------------------------------------
-- Ajustes no fluxo do TCE (mesmas funções de 20261127010000_tce_review_flow)
------------------------------------------------------------------------------

-- Reabrir o TCE devolve o PAE em análise/aprovado para correção.
create or replace function public.review_tce(p_case uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tce    public.tce_documents;
  v_pae    public.pae_documents;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_pae_reason constant text := 'O TCE foi reaberto para correção. Confira o PAE e envie de novo quando o TCE for aprovado.';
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

    -- O PAE depende do TCE aprovado (T017): volta junto para correção.
    select * into v_pae from public.pae_documents where case_id = p_case for update;
    if found and v_pae.status in ('submitted', 'approved') then
      perform set_config('app.pae_transition', 'on', true);
      update public.pae_documents set review_note = v_pae_reason, approved_at = null, approved_by = null
       where id = v_pae.id;
      perform public.pae_transition(v_pae, 'changes_requested', v_pae_reason);
    end if;
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

-- Registrar o TCE assinado recalcula o início válido (RN-PAE-01).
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

  perform public.case_refresh_valid_start(p_case);  -- RN-PAE-01, se o PAE já estiver aprovado
end;
$$;

