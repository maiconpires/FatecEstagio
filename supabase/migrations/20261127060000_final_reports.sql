-- T033 / T034. Relatório Final de Estágio (spec §3.5; decisões em §8, "Relatório Final",
-- 2026-11-27):
--
-- - Um por processo; só com o estágio em andamento e início válido definido.
-- - Período: do início válido ao término informado pelo aluno (até o fim da vigência);
--   envio só com o término já passado.
-- - RN-RF-01 (T034): envio exige o PAE aprovado e ao menos um relatório parcial
--   aprovado — exceto se a vigência do TCE tiver no máximo 6 meses.
-- - RN-RF-02: total de horas não passa do máximo pelo TCE no período (bloqueia); a
--   divergência com os relatórios parciais é só aviso (dados em hours_check).
-- - Organograma: imagem enviada pelo aluno (documents, kind 'org_chart'), inserida no
--   documento; não pode ser apagada com o relatório enviado ou aprovado.
-- - Nome do Coordenador de Curso digitado pelo aluno (não tem conta no sistema).
-- - Mesmo fluxo dos demais documentos; dados do aluno copiados a cada envio.

alter table public.documents drop constraint documents_kind_check;
alter table public.documents
  add constraint documents_kind_check check (kind in (
    'tce_signed', 'pae_signed', 'insurance_copy', 'partial_report_signed', 'final_report_signed',
    'evaluation_signed', 'tatce_signed', 'rtce_signed', 'equivalence_proof', 'org_chart', 'other'));

create table public.final_reports (
  id                      uuid primary key default gen_random_uuid(),
  case_id                 uuid not null unique references public.internship_cases (id),
  student_period          smallint check (student_period between 1 and 12),
  period_end              date,
  total_hours             integer check (total_hours > 0),
  course_coordinator_name text,
  company_history         text,
  main_products           text,
  company_objectives      text,
  company_mission         text,
  economic_sector         text,
  area_functions          text,
  related_courses         text,
  equipment               text,
  other_descriptions      text,  -- opcional
  activities_description  text,
  suggestions             text,
  conclusion              text,
  org_chart_document_id   uuid references public.documents (id) on delete set null,
  status                  text not null default 'draft'
                          check (status in ('draft', 'submitted', 'changes_requested', 'approved')),
  student_snapshot        jsonb,
  submitted_at            timestamptz,
  review_note             text,
  approved_at             timestamptz,
  approved_by             uuid references public.profiles (id),
  generated_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

alter table public.review_events drop constraint review_events_subject_table_check;
alter table public.review_events
  add constraint review_events_subject_table_check
  check (subject_table in ('tce_documents', 'pae_documents', 'partial_reports', 'final_reports', 'internship_cases'));

create function public.final_reports_guard()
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
      v_max := public.max_hours_in_period(v_tce.weekly_hours, v_case.valid_start_date, new.period_end);
      if new.total_hours > v_max then
        raise exception 'O período comporta no máximo % horas (% horas semanais do TCE × % semanas).',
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

create trigger final_reports_guard
  before insert or update on public.final_reports
  for each row execute function public.final_reports_guard();

create trigger final_reports_touch before update on public.final_reports
  for each row execute function public.touch_updated_at();

revoke all on function public.final_reports_guard() from public, anon, authenticated;

alter table public.final_reports enable row level security;
revoke all on public.final_reports from anon, authenticated;
grant select on public.final_reports to authenticated;
grant insert (case_id, student_period, period_end, total_hours, course_coordinator_name, company_history, main_products,
              company_objectives, company_mission, economic_sector, area_functions, related_courses, equipment,
              other_descriptions, activities_description, suggestions, conclusion, org_chart_document_id)
  on public.final_reports to authenticated;
grant update (student_period, period_end, total_hours, course_coordinator_name, company_history, main_products,
              company_objectives, company_mission, economic_sector, area_functions, related_courses, equipment,
              other_descriptions, activities_description, suggestions, conclusion, org_chart_document_id)
  on public.final_reports to authenticated;

create policy final_reports_select on public.final_reports
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));

create policy final_reports_insert on public.final_reports
  for insert to authenticated
  with check (public.is_case_owner(case_id) and (select public.current_app_role()) = 'student');

create policy final_reports_update on public.final_reports
  for update to authenticated
  using (public.is_case_owner(case_id));

------------------------------------------------------------------------------
-- O organograma de um relatório enviado/aprovado não pode ser apagado
------------------------------------------------------------------------------
create function public.document_locked(p_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.final_reports f
     where f.org_chart_document_id = p_document and f.status not in ('draft', 'changes_requested'))
$$;

revoke all on function public.document_locked(uuid) from public, anon;
grant execute on function public.document_locked(uuid) to authenticated;

drop policy documents_delete on public.documents;
create policy documents_delete on public.documents
  for delete to authenticated
  using (uploaded_by = (select auth.uid()) and public.case_accepts_documents(case_id) and not public.document_locked(id));

drop policy case_documents_delete on storage.objects;
create policy case_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'case-documents'
    and exists (
      select 1 from public.documents d
       where d.storage_path = storage.objects.name and d.uploaded_by = (select auth.uid())
         and public.case_accepts_documents(d.case_id) and not public.document_locked(d.id))
  );

------------------------------------------------------------------------------
-- Funções internas
------------------------------------------------------------------------------

-- O que falta para enviar (mesmos rótulos de finalReportMissing no front).
create function public.final_report_pending(p_report public.final_reports, p_student jsonb)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v     text[] := '{}';
  blank constant text := '^\s*$';
begin
  if p_report.student_period is null then v := v || 'Semestre ou ano que você está cursando'::text; end if;
  if p_report.period_end is null then v := v || 'Término do período do estágio'::text; end if;
  if p_report.total_hours is null then v := v || 'Total de horas do estágio'::text; end if;
  if coalesce(p_report.course_coordinator_name, '') ~ blank then v := v || 'Nome do Coordenador de Curso'::text; end if;
  if coalesce(p_report.company_history, '') ~ blank then v := v || 'Histórico da empresa'::text; end if;
  if coalesce(p_report.main_products, '') ~ blank then v := v || 'Principais produtos'::text; end if;
  if coalesce(p_report.company_objectives, '') ~ blank then v := v || 'Objetivos da empresa'::text; end if;
  if coalesce(p_report.company_mission, '') ~ blank then v := v || 'Política e missão da empresa'::text; end if;
  if coalesce(p_report.economic_sector, '') ~ blank then v := v || 'Setor econômico'::text; end if;
  if p_report.org_chart_document_id is null then v := v || 'Organograma da área (imagem)'::text; end if;
  if coalesce(p_report.area_functions, '') ~ blank then v := v || 'Principais funções da área'::text; end if;
  if coalesce(p_report.related_courses, '') ~ blank then v := v || 'Disciplinas relacionadas ao estágio'::text; end if;
  if coalesce(p_report.equipment, '') ~ blank then v := v || 'Equipamentos e seu manejo'::text; end if;
  if coalesce(p_report.activities_description, '') ~ blank then v := v || 'Atividades desenvolvidas no estágio'::text; end if;
  if coalesce(p_report.suggestions, '') ~ blank then v := v || 'Sugestões'::text; end if;
  if coalesce(p_report.conclusion, '') ~ blank then v := v || 'Conclusão'::text; end if;
  if p_student is null then v := v || 'Cadastro do aluno (planilha da secretaria)'::text; end if;
  return v;
end;
$$;

create function public.final_report_transition(p_report public.final_reports, p_to text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.final_transition', 'on', true);
  update public.final_reports set status = p_to where id = p_report.id;
  perform set_config('app.final_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_report.case_id, 'final_reports', p_report.id, p_report.status, p_to, p_reason, auth.uid());
end;
$$;

-- Dados do documento e das checagens de RN-RF-01/02 (src/features/reports/finalReportDocument.ts).
create function public.final_report_payload(p_report public.final_reports)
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
    'pae_approved', v_pae.status = 'approved',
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

revoke all on function public.final_report_pending(public.final_reports, jsonb),
  public.final_report_transition(public.final_reports, text, text),
  public.final_report_payload(public.final_reports)
  from public, anon, authenticated;

------------------------------------------------------------------------------
-- rpc
------------------------------------------------------------------------------
create function public.final_report_document_data(p_report uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_report public.final_reports;
begin
  select * into v_report from public.final_reports where id = p_report;
  if not found or not (public.is_case_owner(v_report.case_id) or public.is_case_coordinator(v_report.case_id)) then
    raise exception 'Relatório não encontrado.' using errcode = '42501';
  end if;
  return public.final_report_payload(v_report);
end;
$$;

create function public.submit_final_report(p_report uuid)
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

  perform set_config('app.final_transition', 'on', true);
  update public.final_reports set student_snapshot = v_student, submitted_at = now() where id = v_report.id;
  perform public.final_report_transition(v_report, 'submitted', null);
end;
$$;

create function public.review_final_report(p_report uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.final_reports;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_report from public.final_reports where id = p_report for update;
  if not found or not public.is_case_coordinator(v_report.case_id) then
    raise exception 'Só o coordenador de estágio do curso analisa o relatório.' using errcode = '42501';
  end if;
  if p_decision = 'approve' then
    if v_report.status <> 'submitted' then
      raise exception 'Só um relatório em análise pode ser aprovado.' using errcode = '23514';
    end if;
    perform set_config('app.final_transition', 'on', true);
    update public.final_reports set approved_at = now(), approved_by = auth.uid(), review_note = null where id = v_report.id;
    perform public.final_report_transition(v_report, 'approved', v_reason);
  elsif p_decision = 'request_changes' then
    if v_report.status not in ('submitted', 'approved') then
      raise exception 'Só um relatório em análise ou aprovado pode voltar para correção.' using errcode = '23514';
    end if;
    if v_reason is null then
      raise exception 'Informe o motivo da correção.' using errcode = '23514';
    end if;
    perform set_config('app.final_transition', 'on', true);
    update public.final_reports set review_note = v_reason, approved_at = null, approved_by = null where id = v_report.id;
    perform public.final_report_transition(v_report, 'changes_requested', v_reason);
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

create function public.generate_final_report(p_report uuid)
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
  if v_report.status <> 'approved' then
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

revoke all on function public.final_report_document_data(uuid), public.submit_final_report(uuid),
  public.review_final_report(uuid, text, text), public.generate_final_report(uuid) from public, anon;
grant execute on function public.final_report_document_data(uuid), public.submit_final_report(uuid),
  public.review_final_report(uuid, text, text), public.generate_final_report(uuid) to authenticated;
