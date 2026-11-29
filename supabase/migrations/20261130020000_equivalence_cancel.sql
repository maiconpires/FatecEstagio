-- Encerramento do processo de equivalência sem parecer (spec §8, "Equivalência — duas
-- análises", 2026-11-30): por falecimento do aluno, desistência do estágio, desistência
-- do curso ou outro motivo (descrição obrigatória). Só o Coordenador de Estágio encerra,
-- em qualquer etapa antes da ficha assinada — inclusive já na pré-análise e sem pedido
-- criado. O pedido vai a `cancelled` (sem decisão) e o processo a `completed` com
-- final_result `cancelled`. Encerrado não muda mais.

alter table public.internship_cases drop constraint internship_cases_final_result_check;
alter table public.internship_cases
  add constraint internship_cases_final_result_check check (final_result in ('approved', 'rejected', 'cancelled'));

alter table public.equivalence_requests drop constraint equivalence_requests_status_check;
alter table public.equivalence_requests
  add constraint equivalence_requests_status_check
  check (status in ('draft', 'submitted', 'changes_requested', 'pre_approved', 'received', 'returned', 'decided', 'signed',
                    'cancelled'));

alter table public.equivalence_requests
  add column cancel_reason text check (cancel_reason in ('death', 'internship_withdrawal', 'course_withdrawal', 'other')),
  add column cancel_note   text check (cancel_note is null or char_length(cancel_note) <= 2000),
  add constraint equivalence_requests_cancel check (
    ((status = 'cancelled') = (cancel_reason is not null))
    and (cancel_reason is distinct from 'other' or btrim(coalesce(cancel_note, '')) <> ''));

create function public.cancel_equivalence(p_case uuid, p_reason text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case  public.internship_cases;
  v_req   public.equivalence_requests;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_label text;
  v_text  text;
begin
  if not public.is_case_coordinator(p_case) then
    raise exception 'Só o coordenador de estágio do curso encerra o processo.' using errcode = '42501';
  end if;
  select * into v_case from public.internship_cases where id = p_case for update;
  if v_case.modality is distinct from 'equivalence' or v_case.status <> 'open' then
    raise exception 'Só um processo de equivalência aberto pode ser encerrado sem parecer.' using errcode = '23514';
  end if;
  v_label := case p_reason
               when 'death' then 'falecimento do aluno'
               when 'internship_withdrawal' then 'desistência do estágio'
               when 'course_withdrawal' then 'desistência do curso'
               when 'other' then 'outro motivo' end;
  if v_label is null then
    raise exception 'Motivo de encerramento inválido: %.', p_reason using errcode = '22023';
  end if;
  if p_reason = 'other' and v_note is null then
    raise exception 'Descreva o motivo do encerramento.' using errcode = '23514';
  end if;
  v_text := 'Encerrado sem parecer: ' || v_label || coalesce(' — ' || v_note, '');

  select * into v_req from public.equivalence_requests where case_id = p_case for update;
  if found then
    perform set_config('app.equivalence_transition', 'on', true);
    update public.equivalence_requests
       set status = 'cancelled', cancel_reason = p_reason, cancel_note = v_note,
           decision = null, remaining_hours = null, decision_reason = null, decided_at = null, decided_by = null
     where id = v_req.id;
    perform set_config('app.equivalence_transition', 'off', true);
    insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
    values (p_case, 'equivalence_requests', v_req.id, v_req.status, 'cancelled', v_text, auth.uid());
  end if;

  perform set_config('app.case_transition', 'on', true);
  update public.internship_cases
     set status = 'completed', final_result = 'cancelled', final_reason = v_text, closed_at = now(), closed_by = auth.uid()
   where id = p_case;
  perform set_config('app.case_transition', 'off', true);
  insert into public.review_events (case_id, subject_table, subject_id, from_status, to_status, reason, actor_id)
  values (p_case, 'internship_cases', p_case, v_case.status, 'completed', v_text, auth.uid());
end;
$$;

revoke all on function public.cancel_equivalence(uuid, text, text) from public, anon;
grant execute on function public.cancel_equivalence(uuid, text, text) to authenticated;
