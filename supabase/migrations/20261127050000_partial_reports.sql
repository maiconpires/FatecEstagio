-- T030 / T031. Relatório de Atividades Parcial (spec §3.4; decisões em §8, "Relatório
-- Parcial", 2026-11-27):
--
-- - Só existe com o estágio em andamento e início válido definido (PAE aprovado + TCE
--   assinado, RN-PAE-01).
-- - Período: começa no início válido ou depois, termina até hoje e dentro da vigência
--   do TCE, no máximo 6 meses; períodos de relatórios do mesmo processo não se
--   sobrepõem (RN-RP-02, exclusion constraint).
-- - Horas declaradas não passam de horas semanais do TCE × semanas do período.
-- - Mesmo fluxo do PAE: draft → submitted → changes_requested | approved; os dados do
--   aluno são copiados a cada envio e ficam definitivos na aprovação (RN-IMP-08).
-- - O semestre/ano vem da abertura do processo, mas o aluno confirma em cada relatório.

create extension if not exists btree_gist with schema extensions;

create table public.partial_reports (
  id                uuid primary key default gen_random_uuid(),
  case_id           uuid not null references public.internship_cases (id),
  student_period    smallint check (student_period between 1 and 12),
  period_start      date,
  period_end        date,
  hours_logged      integer check (hours_logged > 0),
  hiring            text,  -- "forma como aconteceu sua contratação"
  schedule_progress text,  -- "desenvolvimento de seu cronograma"
  preparation       text,  -- "preparação para o início do estágio"
  activities        jsonb not null default '[]'
                    check (jsonb_typeof(activities) = 'array' and jsonb_array_length(activities) <= 30),
  difficulties      text,
  course_knowledge  text,  -- "aplicações de conhecimentos desenvolvidos pelas disciplinas"
  new_tools         text,
  other_comments    text,  -- opcional
  status            text not null default 'draft'
                    check (status in ('draft', 'submitted', 'changes_requested', 'approved')),
  student_snapshot  jsonb,
  submitted_at      timestamptz,
  review_note       text,
  approved_at       timestamptz,
  approved_by       uuid references public.profiles (id),
  generated_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint partial_reports_period_order check (period_end is null or period_start is null or period_end >= period_start),
  constraint partial_reports_period_max check (
    period_end is null or period_start is null or period_end < (period_start + interval '6 months')::date),
  constraint partial_reports_no_overlap exclude using gist (
    case_id with =, daterange(period_start, period_end, '[]') with &&)
    where (period_start is not null and period_end is not null)
);

create index partial_reports_case_idx on public.partial_reports (case_id, period_start);

alter table public.review_events drop constraint review_events_subject_table_check;
alter table public.review_events
  add constraint review_events_subject_table_check
  check (subject_table in ('tce_documents', 'pae_documents', 'partial_reports', 'internship_cases'));

-- Máximo de horas no período pela jornada do TCE (semanas começadas contam inteiras).
create function public.max_hours_in_period(p_weekly numeric, p_start date, p_end date)
returns integer
language sql
immutable
set search_path = ''
as $$ select (p_weekly * ceil((p_end - p_start + 1) / 7.0))::integer $$;

create function public.partial_reports_guard()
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
        case old.status when 'submitted' then 'em análise' else 'aprovado' end using errcode = '42501';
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

create trigger partial_reports_guard
  before insert or update on public.partial_reports
  for each row execute function public.partial_reports_guard();

create trigger partial_reports_touch before update on public.partial_reports
  for each row execute function public.touch_updated_at();

revoke all on function public.partial_reports_guard() from public, anon, authenticated;

alter table public.partial_reports enable row level security;
revoke all on public.partial_reports from anon, authenticated;
grant select, delete on public.partial_reports to authenticated;
grant insert (case_id, student_period, period_start, period_end, hours_logged, hiring, schedule_progress, preparation,
              activities, difficulties, course_knowledge, new_tools, other_comments)
  on public.partial_reports to authenticated;
grant update (student_period, period_start, period_end, hours_logged, hiring, schedule_progress, preparation,
              activities, difficulties, course_knowledge, new_tools, other_comments)
  on public.partial_reports to authenticated;

create policy partial_reports_select on public.partial_reports
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));

create policy partial_reports_insert on public.partial_reports
  for insert to authenticated
  with check (public.is_case_owner(case_id) and (select public.current_app_role()) = 'student');

create policy partial_reports_update on public.partial_reports
  for update to authenticated
  using (public.is_case_owner(case_id));

-- Rascunho nunca enviado pode ser descartado (libera o período).
create policy partial_reports_delete on public.partial_reports
  for delete to authenticated
  using (public.is_case_owner(case_id) and status = 'draft' and submitted_at is null);

------------------------------------------------------------------------------
-- Funções internas
------------------------------------------------------------------------------

-- O que falta para enviar (mesmos rótulos de reportMissing no front).
create function public.partial_report_pending(p_report public.partial_reports, p_student jsonb)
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
  if p_report.student_period is null then v := v || 'Semestre ou ano que você está cursando'::text; end if;
  if p_report.period_start is null or p_report.period_end is null then v := v || 'Período do relatório'::text; end if;
  if p_report.hours_logged is null then v := v || 'Horas estagiadas no período'::text; end if;
  if coalesce(p_report.hiring, '') ~ blank then v := v || 'Como aconteceu a contratação'::text; end if;
  if coalesce(p_report.schedule_progress, '') ~ blank then v := v || 'Desenvolvimento do cronograma'::text; end if;
  if coalesce(p_report.preparation, '') ~ blank then v := v || 'Preparação para o início do estágio'::text; end if;
  if jsonb_array_length(p_report.activities) = 0 then v := v || 'Ao menos uma atividade desenvolvida'::text; end if;
  for v_item in select * from jsonb_array_elements(p_report.activities)
  loop
    v_idx := v_idx + 1;
    if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'activity', '') ~ blank
       or coalesce(v_item ->> 'comment', '') ~ blank then
      v := v || format('Atividade %s: preencha a atividade e o comentário', v_idx);
    end if;
  end loop;
  if coalesce(p_report.difficulties, '') ~ blank then v := v || 'Dificuldades e soluções'::text; end if;
  if coalesce(p_report.course_knowledge, '') ~ blank then v := v || 'Aplicação dos conhecimentos do curso'::text; end if;
  if coalesce(p_report.new_tools, '') ~ blank then v := v || 'Novas ferramentas, técnicas ou métodos'::text; end if;
  if p_student is null then v := v || 'Cadastro do aluno (planilha da secretaria)'::text; end if;
  return v;
end;
$$;

create function public.partial_report_transition(p_report public.partial_reports, p_to text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.report_transition', 'on', true);
  update public.partial_reports set status = p_to where id = p_report.id;
  perform set_config('app.report_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_report.case_id, 'partial_reports', p_report.id, p_report.status, p_to, p_reason, auth.uid());
end;
$$;

-- Dados do documento (formato que src/features/reports/partialReportDocument.ts espera).
create function public.partial_report_payload(p_report public.partial_reports)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_student jsonb;
  v_tce     public.tce_documents;
begin
  v_student := case when p_report.status in ('draft', 'changes_requested')
                    then public.tce_student_data(p_report.case_id) else p_report.student_snapshot end;
  select * into v_tce from public.tce_documents where case_id = p_report.case_id;
  return jsonb_build_object(
    'status', p_report.status,
    'period_kind', (public.course_rule(v_student ->> 'course')).period_kind,
    'student', v_student,
    'company_name', v_tce.company_snapshot ->> 'legal_name',
    'max_hours', case when p_report.period_start is not null and p_report.period_end is not null and v_tce.weekly_hours is not null
                      then public.max_hours_in_period(v_tce.weekly_hours, p_report.period_start, p_report.period_end) end,
    'report', to_jsonb(p_report) - 'student_snapshot' - 'created_at' - 'updated_at',
    'pending', to_jsonb(public.partial_report_pending(p_report, v_student)));
end;
$$;

revoke all on function public.partial_report_pending(public.partial_reports, jsonb),
  public.partial_report_transition(public.partial_reports, text, text),
  public.partial_report_payload(public.partial_reports)
  from public, anon, authenticated;
revoke all on function public.max_hours_in_period(numeric, date, date) from public, anon;
grant execute on function public.max_hours_in_period(numeric, date, date) to authenticated;

------------------------------------------------------------------------------
-- rpc
------------------------------------------------------------------------------
create function public.partial_report_document_data(p_report uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_report public.partial_reports;
begin
  select * into v_report from public.partial_reports where id = p_report;
  if not found or not (public.is_case_owner(v_report.case_id) or public.is_case_coordinator(v_report.case_id)) then
    raise exception 'Relatório não encontrado.' using errcode = '42501';
  end if;
  return public.partial_report_payload(v_report);
end;
$$;

create function public.submit_partial_report(p_report uuid)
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

create function public.review_partial_report(p_report uuid, p_decision text, p_reason text default null)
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
    perform set_config('app.report_transition', 'on', true);
    update public.partial_reports set review_note = v_reason, approved_at = null, approved_by = null where id = v_report.id;
    perform public.partial_report_transition(v_report, 'changes_requested', v_reason);
  else
    raise exception 'Decisão inválida: %.', p_decision using errcode = '22023';
  end if;
end;
$$;

create function public.generate_partial_report(p_report uuid)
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
  if v_report.status <> 'approved' then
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

revoke all on function public.partial_report_document_data(uuid), public.submit_partial_report(uuid),
  public.review_partial_report(uuid, text, text), public.generate_partial_report(uuid) from public, anon;
grant execute on function public.partial_report_document_data(uuid), public.submit_partial_report(uuid),
  public.review_partial_report(uuid, text, text), public.generate_partial_report(uuid) to authenticated;
