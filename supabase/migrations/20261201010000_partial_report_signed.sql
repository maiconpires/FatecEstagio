-- Relatório Parcial "Assinado" (spec §8, "Entrega do Relatório Parcial em papel",
-- revisto em 2026-12-01): o estado criado em 20261201000000_partial_report_delivered
-- como "entregue" passa a seguir a convenção dos documentos assinados em papel (TCE,
-- PAE, aditivo, rescisão, ficha de equivalência):
--   status 'signed' (rótulo "Assinado"), coluna signed_on, rpc register_<doc>_signed.
--   draft → submitted → changes_requested | approved → signed
-- Os dados existentes (status e histórico) são convertidos.

alter table public.partial_reports drop constraint partial_reports_status_check;
alter table public.partial_reports rename column delivered_on to signed_on;

-- Conversão direta: sem as triggers (guarda de status e trava de processo encerrado).
alter table public.partial_reports disable trigger user;
update public.partial_reports set status = 'signed' where status = 'delivered';
alter table public.partial_reports enable trigger user;
update public.review_events set to_status = 'signed' where subject_table = 'partial_reports' and to_status = 'delivered';
update public.review_events set from_status = 'signed' where subject_table = 'partial_reports' and from_status = 'delivered';

alter table public.partial_reports
  add constraint partial_reports_status_check
  check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'signed'));

drop function public.register_partial_report_delivered(uuid, date);

-- Mesma função de 20261201000000_partial_report_delivered, com "assinado".
create or replace function public.partial_reports_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.report_transition', true), '') = 'on';
  v_case       public.internship_cases;
  v_tce        public.tce_documents;
  v_max        integer;
begin
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'Relatório novo começa como rascunho.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and not v_transition then
    if new.case_id is distinct from old.case_id then
      raise exception 'O processo do relatório não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      raise exception 'O status do relatório muda pelo envio para análise e pela decisão do coordenador.' using errcode = '42501';
    end if;
    if old.status not in ('draft', 'changes_requested') then
      raise exception 'Relatório % não pode ser alterado — o coordenador de estágio pode pedir correção.',
        case old.status when 'submitted' then 'em análise' when 'approved' then 'aprovado' else 'assinado' end
        using errcode = '42501';
    end if;
  end if;

  select * into v_case from public.internship_cases where id = new.case_id;
  if tg_op = 'INSERT' then
    if v_case.modality is distinct from 'conventional' or v_case.status not in ('active', 'extended')
       or v_case.valid_start_date is null then
      raise exception 'O relatório parcial fica disponível com o estágio em andamento: PAE aprovado e TCE assinado.'
        using errcode = '23514';
    end if;
  end if;

  select * into v_tce from public.tce_documents where case_id = new.case_id;
  if new.period_start is not null and v_case.valid_start_date is not null and new.period_start < v_case.valid_start_date then
    raise exception 'O período começa antes do início válido do estágio (%).', to_char(v_case.valid_start_date, 'DD/MM/YYYY')
      using errcode = '23514';
  end if;
  if new.period_end is not null and new.period_end > public.sp_today() then
    raise exception 'O período do relatório não pode terminar depois de hoje.' using errcode = '23514';
  end if;
  if new.period_end is not null and new.period_end > coalesce(v_case.current_end_date, v_tce.end_date) then
    raise exception 'O período passa do fim da vigência do TCE (%).',
      to_char(coalesce(v_case.current_end_date, v_tce.end_date), 'DD/MM/YYYY') using errcode = '23514';
  end if;
  if new.hours_logged is not null and new.period_start is not null and new.period_end is not null
     and v_tce.weekly_hours is not null then
    v_max := public.max_hours_in_period(v_tce.weekly_hours, new.period_start, new.period_end);
    if new.hours_logged > v_max then
      raise exception 'O período comporta no máximo % horas (% horas semanais do TCE × % semanas).',
        v_max, trim_scale(v_tce.weekly_hours), ceil((new.period_end - new.period_start + 1) / 7.0) using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- Coordenador registra o relatório assinado, entregue na Secretaria.
create function public.register_partial_report_signed(p_report uuid, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.partial_reports;
begin
  select * into v_report from public.partial_reports where id = p_report for update;
  if not found or not public.is_case_coordinator(v_report.case_id) then
    raise exception 'Só o coordenador de estágio do curso registra o relatório assinado.' using errcode = '42501';
  end if;
  if v_report.status <> 'approved' then
    raise exception 'Só um relatório aprovado pode ser registrado como assinado.' using errcode = '23514';
  end if;
  if p_signed_on is null or p_signed_on > public.sp_today() then
    raise exception 'Informe a data da assinatura (não pode ser futura).' using errcode = '23514';
  end if;
  if p_signed_on < (v_report.approved_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'A assinatura não pode ser anterior à aprovação do relatório.' using errcode = '23514';
  end if;

  perform set_config('app.report_transition', 'on', true);
  update public.partial_reports set signed_on = p_signed_on where id = v_report.id;
  perform public.partial_report_transition(v_report, 'signed', null);
end;
$$;

revoke all on function public.register_partial_report_signed(uuid, date) from public, anon;
grant execute on function public.register_partial_report_signed(uuid, date) to authenticated;

-- Mesma função de 20261201000000_partial_report_delivered: assinado também é reimpresso.
create or replace function public.generate_partial_report(p_report uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.partial_reports;
begin
  select * into v_report from public.partial_reports where id = p_report for update;
  if not found or not (public.is_case_owner(v_report.case_id) or public.is_case_coordinator(v_report.case_id)) then
    raise exception 'Relatório não encontrado.' using errcode = '42501';
  end if;
  if v_report.status not in ('approved', 'signed') then
    raise exception 'O relatório só pode ser impresso depois de aprovado pelo coordenador de estágio.' using errcode = '23514';
  end if;
  if v_report.generated_at is null then
    perform set_config('app.report_transition', 'on', true);
    update public.partial_reports set generated_at = now() where id = v_report.id returning * into v_report;
    perform set_config('app.report_transition', 'off', true);
  end if;
  return public.partial_report_payload(v_report);
end;
$$;

-- Mesma função de 20261201000000_partial_report_delivered: parcial aprovado ou assinado.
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
    from public.partial_reports where case_id = p_report.case_id and status in ('approved', 'signed');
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

-- Mesma função de 20261201000000_partial_report_delivered, com "assinado" na mensagem.
create or replace function public.close_internship(p_case uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case   public.internship_cases;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso encerra o estágio.' using errcode = '42501';
  end if;
  select * into v_case from public.internship_cases where id = p_case for update;
  if v_case.status not in ('active', 'extended') then
    raise exception 'Só um estágio em andamento pode ser encerrado.' using errcode = '23514';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Parecer inválido: %.', p_decision using errcode = '22023';
  end if;
  if p_decision = 'rejected' and v_reason is null then
    raise exception 'Informe o motivo da reprovação.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.final_reports where case_id = p_case and status = 'approved') then
    raise exception 'O encerramento exige o relatório final aprovado.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.performance_evaluations where case_id = p_case) then
    raise exception 'O encerramento exige a avaliação da empresa registrada.' using errcode = '23514';
  end if;
  if exists (select 1 from public.partial_reports where case_id = p_case and status in ('submitted', 'changes_requested')) then
    raise exception 'Há relatório parcial em análise ou em correção: conclua-o antes de encerrar.' using errcode = '23514';
  end if;
  if exists (select 1 from public.partial_reports where case_id = p_case and status = 'approved') then
    raise exception 'Há relatório parcial aprovado sem o registro do relatório assinado: registre-o antes de encerrar.'
      using errcode = '23514';
  end if;

  perform set_config('app.case_transition', 'on', true);
  update public.internship_cases
     set status = 'completed', final_result = p_decision, final_reason = v_reason, closed_at = now(), closed_by = auth.uid()
   where id = p_case;
  perform set_config('app.case_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_case, 'internship_cases', p_case, v_case.status, 'completed',
          'Parecer final: ' || case p_decision when 'approved' then 'aprovado' else 'reprovado' end
            || coalesce(' — ' || v_reason, ''), auth.uid());
end;
$$;
