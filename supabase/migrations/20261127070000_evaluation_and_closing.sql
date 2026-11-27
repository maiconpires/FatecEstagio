-- T035 + encerramento do processo (spec §3.6 e §8, "Avaliação e encerramento",
-- 2026-11-27):
--
-- - A Avaliação de Desempenho é preenchida no papel pelo supervisor (o sistema gera o
--   documento com a identificação e o Termo de Encerramento). Ao receber, o coordenador
--   registra só o resultado da empresa e a data (register_company_evaluation).
-- - RN-AVAL-01: esse resultado é informativo; o parecer final é do coordenador, que
--   encerra o estágio (close_internship) com o relatório final aprovado e a avaliação
--   registrada. Reprovação exige motivo. O processo vai a "Encerrado" (completed).
-- - Encerrado só pela função; processo encerrado não muda mais.

alter table public.internship_cases
  add column final_result text check (final_result in ('approved', 'rejected')),
  add column final_reason text,
  add column closed_at    timestamptz,
  add column closed_by    uuid references public.profiles (id),
  add constraint internship_cases_final_result check (final_result is null or status = 'completed');

-- Mesma função de 20261127010000_tce_review_flow, com a trava do encerramento.
create or replace function public.internship_cases_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transition boolean := coalesce(current_setting('app.case_transition', true), '') = 'on';
begin
  -- T035: encerramento só pela função close_internship; processo encerrado não muda.
  if not v_transition then
    if old.status = 'completed' then
      raise exception 'Processo encerrado não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status = 'completed' then
      raise exception 'O processo é encerrado pelo parecer final do coordenador (Encerrar o estágio).' using errcode = '42501';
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

------------------------------------------------------------------------------
-- Avaliação da empresa (só o resultado; o documento é preenchido no papel)
------------------------------------------------------------------------------
create table public.performance_evaluations (
  id             uuid primary key default gen_random_uuid(),
  case_id        uuid not null unique references public.internship_cases (id),
  company_result text not null check (company_result in ('approved', 'rejected')),
  evaluated_on   date not null,
  note           text check (note is null or char_length(note) <= 500),
  registered_by  uuid not null default auth.uid() references public.profiles (id),
  registered_at  timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger performance_evaluations_touch before update on public.performance_evaluations
  for each row execute function public.touch_updated_at();

alter table public.performance_evaluations enable row level security;
revoke all on public.performance_evaluations from anon, authenticated;
grant select on public.performance_evaluations to authenticated;
create policy performance_evaluations_select on public.performance_evaluations
  for select to authenticated
  using (public.is_case_owner(case_id) or public.is_case_coordinator(case_id));

alter table public.review_events drop constraint review_events_subject_table_check;
alter table public.review_events
  add constraint review_events_subject_table_check
  check (subject_table in ('tce_documents', 'pae_documents', 'partial_reports', 'final_reports',
                           'performance_evaluations', 'internship_cases'));

-- Coordenador registra (ou corrige) o resultado da avaliação entregue em papel.
create function public.register_company_evaluation(p_case uuid, p_result text, p_evaluated_on date, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.internship_cases;
  v_old  public.performance_evaluations;
  v_new  public.performance_evaluations;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso registra a avaliação da empresa.' using errcode = '42501';
  end if;
  select * into v_case from public.internship_cases where id = p_case;
  if v_case.status not in ('active', 'extended') then
    raise exception 'A avaliação é registrada com o estágio em andamento.' using errcode = '23514';
  end if;
  if p_result not in ('approved', 'rejected') then
    raise exception 'Resultado inválido: %.', p_result using errcode = '22023';
  end if;
  if p_evaluated_on is null or p_evaluated_on > public.sp_today() then
    raise exception 'Informe a data da avaliação (não pode ser futura).' using errcode = '23514';
  end if;

  select * into v_old from public.performance_evaluations where case_id = p_case;
  insert into public.performance_evaluations (case_id, company_result, evaluated_on, note)
  values (p_case, p_result, p_evaluated_on, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (case_id) do update
     set company_result = excluded.company_result, evaluated_on = excluded.evaluated_on, note = excluded.note,
         registered_by = auth.uid(), registered_at = now()
  returning * into v_new;
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_case, 'performance_evaluations', v_new.id, v_old.company_result, p_result,
          'Avaliação da empresa de ' || to_char(p_evaluated_on, 'DD/MM/YYYY'), auth.uid());
end;
$$;

-- Parecer final do estágio (RN-AVAL-01): encerra o processo.
create function public.close_internship(p_case uuid, p_decision text, p_reason text default null)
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

revoke all on function public.register_company_evaluation(uuid, text, date, text), public.close_internship(uuid, text, text)
  from public, anon;
grant execute on function public.register_company_evaluation(uuid, text, date, text), public.close_internship(uuid, text, text)
  to authenticated;
