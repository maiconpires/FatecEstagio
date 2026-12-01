-- Relatório Final: horas, ordem dos envios e dispensa do parcial (spec §8, "Relatório
-- Final — horas e ordem dos envios", 2026-12-02). Revê o RN-RF-02 (que só avisava):
--   * total de horas do final NÃO pode ser menor que a soma das horas dos relatórios
--     parciais aprovados ou assinados (bloqueio no envio);
--   * teto = o maior entre o limite do período pelo TCE e (soma dos parciais + o máximo
--     possível depois do último parcial), para não travar o aluno quando os parciais
--     arredondam semanas começadas;
--   * o término do final não pode ser anterior ao fim do último parcial;
--   * o final não é enviado com parcial em análise ou em correção; com o final enviado
--     ou aprovado, não se envia nem se reabre parcial;
--   * a dispensa do parcial (RN-RF-01, estágio de até 6 meses) passa a usar o término
--     informado no final (duração real), não o fim da vigência.
-- Funções reescritas: final_reports_guard, final_report_payload, submit_final_report,
-- submit_partial_report, review_partial_report.

-- Teto de horas do relatório final para um término (null se faltam dados).
create function public.final_report_hours_limit(p_case uuid, p_period_end date)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_weekly  numeric;
  v_start   date;
  v_partial integer;
  v_last    date;
  v_cap     integer;
  v_after   integer;
begin
  select t.weekly_hours into v_weekly from public.tce_documents t where t.case_id = p_case;
  select c.valid_start_date into v_start from public.internship_cases c where c.id = p_case;
  if v_weekly is null or v_start is null or p_period_end is null then
    return null;
  end if;
  select coalesce(sum(hours_logged), 0), max(period_end) into v_partial, v_last
    from public.partial_reports where case_id = p_case and status in ('approved', 'signed');
  v_cap := public.max_hours_in_period(v_weekly, v_start, p_period_end);
  v_after := case when v_last is not null and v_last < p_period_end
                  then public.max_hours_in_period(v_weekly, v_last + 1, p_period_end) else 0 end;
  return greatest(v_cap, v_partial + v_after);
end;
$$;

revoke all on function public.final_report_hours_limit(uuid, date) from public, anon, authenticated;

-- Mesma função de 20261127060000_final_reports, com o teto acima.
create or replace function public.final_reports_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.final_transition', true), '') = 'on';
  v_case       public.internship_cases;
  v_tce        public.tce_documents;
  v_doc        public.documents;
  v_end        date;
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
      raise exception 'Relatório final % não pode ser alterado — o coordenador de estágio pode pedir correção.',
        case old.status when 'submitted' then 'em análise' else 'aprovado' end using errcode = '42501';
    end if;
  end if;

  select * into v_case from public.internship_cases where id = new.case_id;
  if tg_op = 'INSERT' and (v_case.modality is distinct from 'conventional' or v_case.status not in ('active', 'extended')
                           or v_case.valid_start_date is null) then
    raise exception 'O relatório final fica disponível com o estágio em andamento: PAE aprovado e TCE assinado.'
      using errcode = '23514';
  end if;

  select * into v_tce from public.tce_documents where case_id = new.case_id;
  v_end := coalesce(v_case.current_end_date, v_tce.end_date);
  if new.period_end is not null then
    if new.period_end < v_case.valid_start_date then
      raise exception 'O término é antes do início válido do estágio (%).', to_char(v_case.valid_start_date, 'DD/MM/YYYY')
        using errcode = '23514';
    end if;
    if new.period_end > v_end then
      raise exception 'O término passa do fim da vigência do TCE (%).', to_char(v_end, 'DD/MM/YYYY') using errcode = '23514';
    end if;
    if new.total_hours is not null and v_tce.weekly_hours is not null then
      v_max := public.final_report_hours_limit(new.case_id, new.period_end);
      if new.total_hours > v_max then
        raise exception 'O período comporta no máximo % horas (% horas semanais do TCE × % semanas, considerando os relatórios parciais aprovados).',
          v_max, trim_scale(v_tce.weekly_hours), ceil((new.period_end - v_case.valid_start_date + 1) / 7.0)
          using errcode = '23514';
      end if;
    end if;
  end if;

  if new.org_chart_document_id is not null and new.org_chart_document_id is distinct from
     (case when tg_op = 'UPDATE' then old.org_chart_document_id end) then
    select * into v_doc from public.documents where id = new.org_chart_document_id;
    if v_doc.case_id is distinct from new.case_id or v_doc.kind <> 'org_chart'
       or v_doc.content_type not in ('image/png', 'image/jpeg') then
      raise exception 'O organograma tem de ser uma imagem JPG ou PNG enviada neste processo.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- Mesma função de 20261201010000_partial_report_signed, com o teto de horas novo e a
-- dispensa do parcial pelo término informado (duração real: início válido + 6 meses).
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
  v_pending_part integer;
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
  select count(*) into v_pending_part
    from public.partial_reports where case_id = p_report.case_id and status in ('submitted', 'changes_requested');
  -- RN-RF-01 (revista): estágio de até 6 meses dispensa o relatório parcial; vale o
  -- término informado no final (sem ele ainda, o fim da vigência).
  v_short := coalesce(coalesce(p_report.period_end, coalesce(v_case.current_end_date, v_tce.end_date))
                      < (coalesce(v_case.valid_start_date, v_tce.start_date) + interval '6 months')::date, false);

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
      'pending_partials', v_pending_part,
      'max_total', public.final_report_hours_limit(p_report.case_id, p_report.period_end),
      'max_after_partials', case when p_report.period_end is not null and v_tce.weekly_hours is not null
                                 and coalesce(v_last_end, v_case.valid_start_date - 1) < p_report.period_end
                                 then public.max_hours_in_period(v_tce.weekly_hours,
                                        coalesce(v_last_end + 1, v_case.valid_start_date), p_report.period_end)
                                 else 0 end),
    'report', to_jsonb(p_report) - 'student_snapshot' - 'created_at' - 'updated_at',
    'pending', to_jsonb(public.final_report_pending(p_report, v_student)));
end;
$$;

-- Mesma função de 20261127060000_final_reports, com as checagens de horas e de ordem.
create or replace function public.submit_final_report(p_report uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report  public.final_reports;
  v_student jsonb;
  v_payload jsonb;
  v_missing text[];
  v_sum     integer;
  v_last    date;
  v_limit   integer;
begin
  select * into v_report from public.final_reports where id = p_report for update;
  if not found or not public.is_case_owner(v_report.case_id) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia o relatório para análise.' using errcode = '42501';
  end if;
  if v_report.status not in ('draft', 'changes_requested') then
    raise exception 'Este relatório já foi enviado para análise.' using errcode = '23514';
  end if;
  v_student := public.tce_student_data(v_report.case_id);
  v_missing := public.final_report_pending(v_report, v_student);
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o relatório: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;
  if v_report.period_end > public.sp_today() then
    raise exception 'O relatório final só pode ser enviado depois do término informado (%).',
      to_char(v_report.period_end, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  v_payload := public.final_report_payload(v_report);
  if not (v_payload ->> 'pae_approved')::boolean then
    raise exception 'O relatório final exige o PAE aprovado (RN-RF-01).' using errcode = '23514';
  end if;
  if not (v_payload -> 'rf01' ->> 'short_internship')::boolean and not (v_payload -> 'rf01' ->> 'has_approved_partial')::boolean then
    raise exception 'O relatório final exige ao menos um relatório parcial aprovado — só estágios de até 6 meses dispensam (RN-RF-01).'
      using errcode = '23514';
  end if;

  if exists (select 1 from public.partial_reports
              where case_id = v_report.case_id and status in ('submitted', 'changes_requested')) then
    raise exception 'Há relatório parcial em análise ou em correção: espere a aprovação (ou descarte o rascunho) antes de enviar o relatório final.'
      using errcode = '23514';
  end if;
  select coalesce(sum(hours_logged), 0), max(period_end) into v_sum, v_last
    from public.partial_reports where case_id = v_report.case_id and status in ('approved', 'signed');
  if v_last is not null and v_report.period_end < v_last then
    raise exception 'O término do estágio (%) é anterior ao fim do último relatório parcial (%).',
      to_char(v_report.period_end, 'DD/MM/YYYY'), to_char(v_last, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  if v_report.total_hours < v_sum then
    raise exception 'O total de horas (%) é menor que a soma dos relatórios parciais aprovados (% h).', v_report.total_hours, v_sum
      using errcode = '23514';
  end if;
  v_limit := public.final_report_hours_limit(v_report.case_id, v_report.period_end);
  if v_limit is not null and v_report.total_hours > v_limit then
    raise exception 'O período comporta no máximo % horas, considerando os relatórios parciais aprovados.', v_limit
      using errcode = '23514';
  end if;

  perform set_config('app.final_transition', 'on', true);
  update public.final_reports set student_snapshot = v_student, submitted_at = now() where id = v_report.id;
  perform public.final_report_transition(v_report, 'submitted', null);
end;
$$;

-- Mesma função de 20261127050000_partial_reports: com o relatório final enviado ou
-- aprovado, não se envia relatório parcial.
create or replace function public.submit_partial_report(p_report uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report  public.partial_reports;
  v_student jsonb;
  v_missing text[];
begin
  select * into v_report from public.partial_reports where id = p_report for update;
  if not found or not public.is_case_owner(v_report.case_id) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia o relatório para análise.' using errcode = '42501';
  end if;
  if v_report.status not in ('draft', 'changes_requested') then
    raise exception 'Este relatório já foi enviado para análise.' using errcode = '23514';
  end if;
  if exists (select 1 from public.final_reports where case_id = v_report.case_id and status in ('submitted', 'approved')) then
    raise exception 'O relatório final já foi enviado: não dá mais para enviar relatório parcial. Fale com o coordenador de estágio.'
      using errcode = '23514';
  end if;
  v_student := public.tce_student_data(v_report.case_id);
  v_missing := public.partial_report_pending(v_report, v_student);
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o relatório: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;

  perform set_config('app.report_transition', 'on', true);
  update public.partial_reports set student_snapshot = v_student, submitted_at = now() where id = v_report.id;
  perform public.partial_report_transition(v_report, 'submitted', null);
end;
$$;

-- Mesma função de 20261127050000_partial_reports: com o relatório final enviado ou
-- aprovado, o parcial não volta para correção (as horas dele já entraram no total).
create or replace function public.review_partial_report(p_report uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.partial_reports;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_report from public.partial_reports where id = p_report for update;
  if not found or not public.is_case_coordinator(v_report.case_id) then
    raise exception 'Só o coordenador de estágio do curso analisa o relatório.' using errcode = '42501';
  end if;
  if p_decision = 'approve' then
    if v_report.status <> 'submitted' then
      raise exception 'Só um relatório em análise pode ser aprovado.' using errcode = '23514';
    end if;
    perform set_config('app.report_transition', 'on', true);
    update public.partial_reports set approved_at = now(), approved_by = auth.uid(), review_note = null where id = v_report.id;
    perform public.partial_report_transition(v_report, 'approved', v_reason);
  elsif p_decision = 'request_changes' then
    if v_report.status not in ('submitted', 'approved') then
      raise exception 'Só um relatório em análise ou aprovado pode voltar para correção.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    if exists (select 1 from public.final_reports where case_id = v_report.case_id and status in ('submitted', 'approved')) then
      raise exception 'O relatório final já foi enviado: o relatório parcial não volta para correção. Peça primeiro a correção do relatório final.'
        using errcode = '23514';
    end if;
    perform set_config('app.report_transition', 'on', true);
    update public.partial_reports set review_note = v_reason, approved_at = null, approved_by = null where id = v_report.id;
    perform public.partial_report_transition(v_report, 'changes_requested', v_reason);
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;
