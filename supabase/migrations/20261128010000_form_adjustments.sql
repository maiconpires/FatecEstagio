-- Ajustes do 2º teste completo (spec §8, "Ajustes do 2º teste", 2026-11-28):
--
-- - Caixa alta: textos do cadastro da concedente, da apólice (TCE e aditivo), do PAE
--   (menos o cronograma) e do endereço do aluno são gravados em maiúsculas. Só valores
--   novos ou alterados (dados já gravados e cópias enviadas não mudam).
-- - A cópia da apólice de seguro (anexo "insurance_copy") passa a ser obrigatória para
--   enviar o TCE e não pode ser apagada com o TCE enviado, aprovado ou assinado.
-- - A data de definição do PAE não pode ser anterior ao envio do TCE para análise.
-- - E-mail preferencial do aluno com o mesmo formato conferido nos demais e-mails.

------------------------------------------------------------------------------
-- Caixa alta
------------------------------------------------------------------------------
-- Colunas passadas como argumentos do trigger; só mexe no que foi inserido/alterado.
create function public.uppercase_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_new   jsonb := to_jsonb(new);
  v_old   jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_patch jsonb := '{}';
  v_col   text;
begin
  foreach v_col in array tg_argv
  loop
    if v_new ->> v_col is not null
       and (v_old is null or v_new -> v_col is distinct from v_old -> v_col)
       and v_new ->> v_col <> upper(v_new ->> v_col) then
      v_patch := v_patch || jsonb_build_object(v_col, upper(v_new ->> v_col));
    end if;
  end loop;
  if v_patch <> '{}' then
    new := jsonb_populate_record(new, v_patch);
  end if;
  return new;
end;
$$;

revoke all on function public.uppercase_columns() from public, anon, authenticated;

-- "z_": roda depois dos demais triggers BEFORE (ordem alfabética).
create trigger z_uppercase before insert or update on public.companies
  for each row execute function public.uppercase_columns(
    'legal_name', 'address', 'address_district', 'address_city', 'address_state', 'legal_rep_name', 'legal_rep_role');
create trigger z_uppercase before insert or update on public.tce_documents
  for each row execute function public.uppercase_columns('insurance_policy_number', 'insurance_company');
create trigger z_uppercase before insert or update on public.tce_amendments
  for each row execute function public.uppercase_columns('insurance_policy_number', 'insurance_company');
create trigger z_uppercase before insert or update on public.pae_documents
  for each row execute function public.uppercase_columns('department', 'supervisor_name', 'supervisor_role');
create trigger z_uppercase before insert or update on public.student_profile_details
  for each row execute function public.uppercase_columns('address_street', 'address_district', 'address_city', 'address_state');

------------------------------------------------------------------------------
-- E-mail preferencial do aluno
------------------------------------------------------------------------------
alter table public.student_profile_details
  add constraint student_profile_details_email_format
  check (preferred_email is null or preferred_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

------------------------------------------------------------------------------
-- Cópia da apólice obrigatória no envio do TCE
------------------------------------------------------------------------------
-- Mesma função de 20261127010000_tce_review_flow, com a exigência da cópia da apólice.
create or replace function public.submit_tce(p_case uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tce     public.tce_documents;
  v_student jsonb;
  v_company jsonb;
  v_missing text[];
begin
  if not public.is_case_owner(p_case) or (select public.current_app_role()) <> 'student' then
    raise exception 'Só o aluno do processo envia o TCE para análise.' using errcode = '42501';
  end if;
  select * into v_tce from public.tce_documents where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem TCE.' using errcode = 'P0002';
  end if;
  if v_tce.status not in ('draft', 'changes_requested') then
    raise exception 'Este TCE já foi enviado para análise.' using errcode = '23514';
  end if;

  v_student := public.tce_student_data(p_case);
  v_company := public.tce_company_data(v_tce.company_id);
  v_missing := public.tce_pending(v_tce, v_company, v_student);
  if not exists (select 1 from public.documents where case_id = p_case and kind = 'insurance_copy') then
    v_missing := v_missing || 'Cópia da apólice de seguro (anexo)'::text;
  end if;
  if cardinality(v_missing) > 0 then
    raise exception 'Faltam dados para enviar o TCE: %.', array_to_string(v_missing, '; ') using errcode = '23514';
  end if;
  perform public.tce_assert_not_retroactive(v_tce);

  perform set_config('app.tce_transition', 'on', true);
  update public.tce_documents
     set student_snapshot = v_student, company_snapshot = v_company, submitted_at = now()
   where id = v_tce.id;
  perform public.tce_transition(v_tce, 'submitted', null);
end;
$$;

-- Mesma função de 20261127060000_final_reports: também trava a cópia da apólice com o
-- TCE fora de rascunho/correção (o coordenador pede correção para liberar a troca).
create or replace function public.document_locked(p_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.final_reports f
     where f.org_chart_document_id = p_document and f.status not in ('draft', 'changes_requested'))
  or exists (
    select 1 from public.documents d
      join public.tce_documents t on t.case_id = d.case_id
     where d.id = p_document and d.kind = 'insurance_copy' and t.status not in ('draft', 'changes_requested'))
$$;

------------------------------------------------------------------------------
-- Data de definição do PAE ≥ envio do TCE
------------------------------------------------------------------------------
-- Mesma função de 20261127030000_post_test_adjustments, com a regra da data do plano.
create or replace function public.pae_pending(p_pae public.pae_documents, p_tce public.tce_documents,
                                              p_student jsonb, p_company jsonb, p_period smallint)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v        text[] := '{}';
  blank    constant text := '^\s*$';
  month    constant text := '^\d{4}-(0[1-9]|1[0-2])$';
  v_item   jsonb;
  v_idx    integer := 0;
  v_first  text := to_char(p_tce.start_date, 'YYYY-MM');
  v_last   text := to_char(p_tce.end_date, 'YYYY-MM');
  v_tce_on date := (p_tce.submitted_at at time zone 'America/Sao_Paulo')::date;
begin
  if p_period is null then v := v || 'Semestre ou ano do aluno no processo'::text; end if;
  if coalesce(p_company ->> 'legal_name', '') ~ blank or coalesce(p_company ->> 'address', '') ~ blank then
    v := v || 'No TCE: nome e endereço da concedente'::text;
  end if;
  if p_tce.work_start is null or p_tce.work_end is null or p_tce.last_weekday is null then
    v := v || 'No TCE: horário e dias da semana'::text;
  end if;
  if p_tce.start_date is null or p_tce.end_date is null then v := v || 'No TCE: vigência (início e fim)'::text; end if;
  if p_tce.annex_type in ('A', 'B') and p_tce.monthly_stipend is null then v := v || 'No TCE: valor da bolsa'::text; end if;
  if coalesce(p_student ->> 'address_street', '') ~ blank or coalesce(p_student ->> 'address_city', '') ~ blank then
    v := v || 'Seu endereço e cidade (em “Meus dados”)'::text;
  end if;

  if coalesce(p_pae.department, '') ~ blank then v := v || 'Divisão ou departamento do estágio'::text; end if;
  if coalesce(p_pae.supervisor_name, '') ~ blank then v := v || 'Nome do supervisor'::text; end if;
  if coalesce(p_pae.supervisor_role, '') ~ blank then v := v || 'Cargo do supervisor'::text; end if;
  if coalesce(p_pae.supervisor_phone, '') ~ blank then v := v || 'Telefone do supervisor'::text; end if;
  if coalesce(p_pae.supervisor_email, '') ~ blank then v := v || 'E-mail do supervisor'::text; end if;
  if p_pae.plan_defined_on is null then
    v := v || 'Data em que o plano foi definido'::text;
  elsif v_tce_on is not null and p_pae.plan_defined_on < v_tce_on then
    v := v || format('Data em que o plano foi definido: não pode ser anterior ao envio do TCE (%s)', to_char(v_tce_on, 'DD/MM/YYYY'));
  end if;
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
    elsif v_first is not null and v_last is not null
          and (v_item ->> 'period_start' < v_first or v_item ->> 'period_end' > v_last) then
      v := v || format('Atividade %s: período fora da vigência do TCE', v_idx);
    end if;
  end loop;
  return v;
end;
$$;
