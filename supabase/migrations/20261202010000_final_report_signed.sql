-- Relatório Final "Assinado" (spec §8, "Relatório Final assinado e encerramento", 2026-12-02):
-- segue a convenção dos documentos assinados em papel (TCE, PAE, relatório parcial,
-- aditivo, rescisão, ficha de equivalência):
--   draft → submitted → changes_requested | approved → signed
--   coluna signed_on; rpc register_final_report_signed (só o coordenador, sem upload).
-- O ENCERRAMENTO (close_internship) passa a exigir o relatório final ASSINADO, não só
-- aprovado. Assinado não volta para correção e continua podendo ser reimpresso.
-- Funções reescritas: final_reports_guard, generate_final_report, close_internship,
-- submit_partial_report, review_partial_report, tce_change_blocker.

alter table public.final_reports add column signed_on date;

alter table public.final_reports drop constraint final_reports_status_check;
alter table public.final_reports
  add constraint final_reports_status_check
  check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'signed'));

-- Mesma função de 20261202000000_final_report_hours, com "assinado" na mensagem de bloqueio.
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
        case old.status when 'submitted' then 'em análise' when 'approved' then 'aprovado' else 'assinado' end
        using errcode = '42501';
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

-- Coordenador registra o relatório final assinado, entregue na Secretaria (com a avaliação).
create function public.register_final_report_signed(p_report uuid, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.final_reports;
begin
  select * into v_report from public.final_reports where id = p_report for update;
  if not found or not public.is_case_coordinator(v_report.case_id) then
    raise exception 'Só o coordenador de estágio do curso registra o relatório final assinado.' using errcode = '42501';
  end if;
  if v_report.status <> 'approved' then
    raise exception 'Só um relatório final aprovado pode ser registrado como assinado.' using errcode = '23514';
  end if;
  if p_signed_on is null or p_signed_on > public.sp_today() then
    raise exception 'Informe a data da assinatura (não pode ser futura).' using errcode = '23514';
  end if;
  if p_signed_on < (v_report.approved_at at time zone 'America/Sao_Paulo')::date then
    raise exception 'A assinatura não pode ser anterior à aprovação do relatório final.' using errcode = '23514';
  end if;

  perform set_config('app.final_transition', 'on', true);
  update public.final_reports set signed_on = p_signed_on where id = v_report.id;
  perform public.final_report_transition(v_report, 'signed', null);
end;
$$;

revoke all on function public.register_final_report_signed(uuid, date) from public, anon;
grant execute on function public.register_final_report_signed(uuid, date) to authenticated;

-- Mesma função de 20261127060000_final_reports: assinado também é reimpresso.
create or replace function public.generate_final_report(p_report uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.final_reports;
begin
  select * into v_report from public.final_reports where id = p_report for update;
  if not found or not (public.is_case_owner(v_report.case_id) or public.is_case_coordinator(v_report.case_id)) then
    raise exception 'Relatório não encontrado.' using errcode = '42501';
  end if;
  if v_report.status not in ('approved', 'signed') then
    raise exception 'O relatório só pode ser impresso depois de aprovado pelo coordenador de estágio.' using errcode = '23514';
  end if;
  if v_report.generated_at is null then
    perform set_config('app.final_transition', 'on', true);
    update public.final_reports set generated_at = now() where id = v_report.id returning * into v_report;
    perform set_config('app.final_transition', 'off', true);
  end if;
  return public.final_report_payload(v_report);
end;
$$;

-- Mesma função de 20261201010000_partial_report_signed, exigindo o relatório final ASSINADO.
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
  if not exists (select 1 from public.final_reports where case_id = p_case and status = 'signed') then
    raise exception 'O encerramento exige o relatório final assinado: registre a entrega do relatório assinado antes de encerrar.'
      using errcode = '23514';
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

-- Mesma função de 20261202000000_final_report_hours: com o final enviado, aprovado ou
-- assinado, não se envia relatório parcial.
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
  if exists (select 1 from public.final_reports where case_id = v_report.case_id and status in ('submitted', 'approved', 'signed')) then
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

-- Mesma função de 20261202000000_final_report_hours: com o final enviado, aprovado ou
-- assinado, o parcial não volta para correção.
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
    if exists (select 1 from public.final_reports where case_id = v_report.case_id and status in ('submitted', 'approved', 'signed')) then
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

-- Mesma função de 20261127090000_amendments_terminations: aditivo e rescisão também não
-- cabem com o relatório final assinado.
create or replace function public.tce_change_blocker(p_case uuid, p_kind text)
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
  if exists (select 1 from public.final_reports where case_id = p_case and status in ('submitted', 'approved', 'signed')) then
    return v_noun || ' não cabe com o relatório final enviado, aprovado ou assinado.';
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
