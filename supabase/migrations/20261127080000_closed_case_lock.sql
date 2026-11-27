-- Processo encerrado (completed) ou rescindido (terminated_early): os documentos não
-- mudam mais — nem status (reabrir, enviar rascunho, aprovar) nem conteúdo. Só a
-- marcação da 1ª impressão (generated_at) continua permitida, para reimprimir.
-- As funções de transição passam por triggers com flag; esta trava vale também para
-- elas (achado na conferência do encerramento, 2026-11-27).

create function public.closed_case_documents_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select status into v_status from public.internship_cases where id = new.case_id;
  if v_status not in ('completed', 'terminated_early') then
    return new;
  end if;
  if tg_op = 'INSERT'
     or (to_jsonb(new) - 'generated_at' - 'updated_at') is distinct from (to_jsonb(old) - 'generated_at' - 'updated_at') then
    raise exception 'Processo encerrado: os documentos não podem mais ser alterados.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.closed_case_documents_lock() from public, anon, authenticated;

-- Nome começando com "a": roda antes dos demais triggers BEFORE (ordem alfabética).
create trigger a_closed_case_lock before insert or update on public.tce_documents
  for each row execute function public.closed_case_documents_lock();
create trigger a_closed_case_lock before insert or update on public.pae_documents
  for each row execute function public.closed_case_documents_lock();
create trigger a_closed_case_lock before insert or update on public.partial_reports
  for each row execute function public.closed_case_documents_lock();
create trigger a_closed_case_lock before insert or update on public.final_reports
  for each row execute function public.closed_case_documents_lock();
