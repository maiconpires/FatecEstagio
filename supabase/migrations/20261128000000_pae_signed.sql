-- PAE assinado (spec §8, "PAE assinado", 2026-11-28 — achado no teste do TESTE-0001):
--
-- - O PAE passa a ter o registro de assinatura, como o TCE: o coordenador registra
--   "PAE assinado entregue" com a data (register_pae_signed), com o PAE aprovado e o
--   TCE já assinado. Assinado, o PAE não é mais reaberto (o TCE assinado também não).
--   draft → submitted → changes_requested | approved → signed
-- - RN-PAE-01 revista: início válido = a data mais tardia entre a ASSINATURA do PAE e o
--   início da vigência do TCE, definida com TCE e PAE assinados. Antes disso, nada de
--   relatório parcial ou final (que dependem do início válido).
-- - O relatório final aceita o PAE aprovado ou assinado.
-- - Dados existentes: processos em andamento sem relatórios e com PAE só aprovado
--   perdem o início válido (só o TESTE-0001 em 2026-11-28); voltam a tê-lo quando o
--   PAE assinado for registrado.

alter table public.pae_documents drop constraint pae_documents_status_check;
alter table public.pae_documents
  add constraint pae_documents_status_check
  check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'signed'));

alter table public.pae_documents
  add column signed_on date;  -- data da assinatura, registrada pelo coordenador

-- Mesma função de 20261127030000_post_test_adjustments, com o estado "assinado".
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
        case old.status when 'submitted' then 'em análise' when 'approved' then 'aprovado' else 'assinado' end
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- RN-PAE-01 (revista): mais tardia entre a assinatura do PAE e o início da vigência; só
-- com TCE e PAE assinados (senão, nulo).
create or replace function public.case_refresh_valid_start(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_valid date;
begin
  select greatest(p.signed_on, t.start_date)
    into v_valid
    from public.tce_documents t
    join public.pae_documents p on p.case_id = t.case_id
   where t.case_id = p_case and t.status = 'signed' and p.status = 'signed';
  update public.internship_cases set valid_start_date = v_valid
   where id = p_case and valid_start_date is distinct from v_valid;
end;
$$;

-- Coordenador registra o PAE assinado entregue (depois do TCE assinado).
create function public.register_pae_signed(p_case uuid, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pae public.pae_documents;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso registra o PAE assinado.' using errcode = '42501';
  end if;
  select * into v_pae from public.pae_documents where case_id = p_case for update;
  if not found or v_pae.status <> 'approved' then
    raise exception 'Só um PAE aprovado pode ser registrado como assinado.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.tce_documents where case_id = p_case and status = 'signed') then
    raise exception 'Registre antes o TCE assinado: o PAE é entregue junto com o TCE.' using errcode = '23514';
  end if;
  if p_signed_on is null or p_signed_on > public.sp_today() then
    raise exception 'Informe a data da assinatura (não pode ser futura).' using errcode = '23514';
  end if;
  if p_signed_on < (v_pae.approved_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'A assinatura não pode ser anterior à aprovação do PAE.' using errcode = '23514';
  end if;

  perform set_config('app.pae_transition', 'on', true);
  update public.pae_documents set signed_on = p_signed_on where id = v_pae.id;
  perform public.pae_transition(v_pae, 'signed', null);
  perform public.case_refresh_valid_start(p_case);  -- RN-PAE-01
end;
$$;

revoke all on function public.register_pae_signed(uuid, date) from public, anon;
grant execute on function public.register_pae_signed(uuid, date) to authenticated;

-- Mesma função de 20261127020000_pae: PAE assinado não volta para correção.
create or replace function public.review_pae(p_case uuid, p_decision text, p_reason text default null)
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

-- Mesma função de 20261127030000_post_test_adjustments: assinado também é reimpresso.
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
  if not found or v_pae.status not in ('approved', 'signed') then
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

-- Mesma função de 20261127060000_final_reports: PAE aprovado ou assinado.
create or replace function public.final_report_payload(p_report public.final_reports)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student      jsonb;
  v_case         public.internship_cases;
  v_tce          public.tce_documents;
  v_pae          public.pae_documents;
  v_doc          public.documents;
  v_partial_hrs  integer;
  v_last_end     date;
  v_has_partial  boolean;
  v_short        boolean;
begin
  v_student := case when p_report.status in ('draft', 'changes_requested')
                    then public.tce_student_data(p_report.case_id) else p_report.student_snapshot end;
  select * into v_case from public.internship_cases where id = p_report.case_id;
  select * into v_tce from public.tce_documents where case_id = p_report.case_id;
  select * into v_pae from public.pae_documents where case_id = p_report.case_id;
  select * into v_doc from public.documents where id = p_report.org_chart_document_id;

  select coalesce(sum(hours_logged), 0), max(period_end), count(*) > 0
    into v_partial_hrs, v_last_end, v_has_partial
    from public.partial_reports where case_id = p_report.case_id and status = 'approved';
  -- RN-RF-01: vigência de até 6 meses dispensa o relatório parcial.
  v_short := coalesce(v_case.current_end_date, v_tce.end_date) < (v_tce.start_date + interval '6 months')::date;

  return jsonb_build_object(
    'status', p_report.status,
    'period_kind', (public.course_rule(v_student ->> 'course')).period_kind,
    'student', v_student,
    'company_name', v_tce.company_snapshot ->> 'legal_name',
    'department', v_pae.department,
    'supervisor_name', v_pae.supervisor_name,
    'supervisor_role', v_pae.supervisor_role,
    'pae_approved', coalesce(v_pae.status in ('approved', 'signed'), false),
    'valid_start_date', v_case.valid_start_date,
    'tce_end_date', coalesce(v_case.current_end_date, v_tce.end_date),
    'org_chart', case when v_doc.id is not null
                      then jsonb_build_object('storage_path', v_doc.storage_path, 'content_type', v_doc.content_type) end,
    'rf01', jsonb_build_object('short_internship', v_short, 'has_approved_partial', v_has_partial),
    'hours_check', jsonb_build_object(
      'partial_hours', v_partial_hrs,
      'last_partial_end', v_last_end,
      'max_total', case when p_report.period_end is not null and v_tce.weekly_hours is not null
                        then public.max_hours_in_period(v_tce.weekly_hours, v_case.valid_start_date, p_report.period_end) end,
      'max_after_partials', case when p_report.period_end is not null and v_tce.weekly_hours is not null
                                 and coalesce(v_last_end, v_case.valid_start_date - 1) < p_report.period_end
                                 then public.max_hours_in_period(v_tce.weekly_hours,
                                        coalesce(v_last_end + 1, v_case.valid_start_date), p_report.period_end)
                                 else 0 end),
    'report', to_jsonb(p_report) - 'student_snapshot' - 'created_at' - 'updated_at',
    'pending', to_jsonb(public.final_report_pending(p_report, v_student)));
end;
$$;

-- Dados existentes: recalcula o início válido dos processos em andamento que ainda não
-- têm relatórios (os que têm ficam como estão, para não invalidar períodos já usados).
do $$
declare
  v_case uuid;
begin
  for v_case in
    select c.id from public.internship_cases c
     where c.valid_start_date is not null and c.status in ('open', 'active', 'extended')
       and not exists (select 1 from public.partial_reports r where r.case_id = c.id)
       and not exists (select 1 from public.final_reports f where f.case_id = c.id)
  loop
    perform public.case_refresh_valid_start(v_case);
  end loop;
end;
$$;
