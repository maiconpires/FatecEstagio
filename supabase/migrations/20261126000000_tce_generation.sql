-- T014. Geração do TCE: rpc generate_tce(case) confere as pendências no banco
-- (constitution §7), congela os dados do aluno na primeira geração (RN-IMP-08) e
-- marca o TCE como "gerado". O .docx é montado no navegador com o retorno da função.

------------------------------------------------------------------------------
-- institution_settings: bloco de assinatura da Fatec nos documentos
--
-- Linha única, preenchida/atualizada à mão no SQL Editor quando muda o Coordenador
-- de Unidade (o CPF dele não fica no código). Nenhum grant para o cliente: só as
-- funções de geração (SECURITY DEFINER) leem.
------------------------------------------------------------------------------
create table public.institution_settings (
  id                     boolean primary key default true check (id),
  unit_coordinator_name  text not null check (btrim(unit_coordinator_name) <> ''),
  unit_coordinator_cpf   text not null check (btrim(unit_coordinator_cpf) <> ''),
  unit_coordinator_email text not null check (btrim(unit_coordinator_email) <> ''),
  signature_place        text not null default 'Mococa/SP',
  updated_at             timestamptz not null default now()
);

alter table public.institution_settings enable row level security;
revoke all on public.institution_settings from anon, authenticated;

create trigger institution_settings_touch before update on public.institution_settings
  for each row execute function public.touch_updated_at();

------------------------------------------------------------------------------
-- Status "gerado" só pela função de geração
--
-- Mesma função de 20261125010000_internship_cases, com a regra nova no fim: nenhum
-- usuário põe o TCE em "gerado" por UPDATE direto (só generate_tce, que liga a flag
-- app.tce_generation na própria transação), e o aluno não muda o status fora dela.
------------------------------------------------------------------------------
create or replace function public.tce_documents_derive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case       public.internship_cases;
  v_company    public.companies;
  v_role       text := (select public.current_app_role());
  v_generating boolean := coalesce(current_setting('app.tce_generation', true), '') = 'on';
begin
  select * into v_case from public.internship_cases where id = new.case_id;
  if v_case.modality is distinct from 'conventional' then
    raise exception 'TCE só existe em processo de estágio convencional.' using errcode = '23514';
  end if;
  if v_case.is_mandatory is null or v_case.is_paid is null then
    raise exception 'Defina se o estágio é obrigatório e se é remunerado antes do TCE (RN-TCE-01).'
      using errcode = '23514';
  end if;

  -- RN-TCE-01: o anexo decorre das respostas, nunca é escolhido.
  new.annex_type := case
    when v_case.is_mandatory and v_case.is_paid then 'B'
    when v_case.is_mandatory then 'C'
    else 'A'
  end;

  select * into v_company from public.companies where id = new.company_id;
  -- A concedente tem que ser do próprio aluno (o id de outra não é visível, mas
  -- poderia ser adivinhado) — o coordenador do curso pode corrigir o vínculo.
  if v_company.created_by is distinct from v_case.student_id and v_role <> 'internship_coordinator' then
    raise exception 'Concedente não pertence a este aluno.' using errcode = '42501';
  end if;
  new.company_tax_id_type := v_company.tax_id_type;  -- RN-TCE-02
  if new.annex_type in ('A', 'B') and v_company.tax_id_type <> 'cnpj' then
    raise exception 'Não há modelo oficial de TCE remunerado para concedente % — procure a coordenação de estágio.',
      upper(v_company.tax_id_type) using errcode = '23514';
  end if;

  -- RN-TCE-04: até 2 anos na mesma concedente, salvo estagiário com deficiência.
  if new.start_date is not null and new.end_date is not null
     and new.end_date > new.start_date + interval '2 years' and not v_case.is_pcd_exception then
    raise exception 'O estágio não pode passar de 2 anos na mesma concedente (RN-TCE-04).'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' and v_role = 'student' then
    if old.status = 'signed' then
      raise exception 'TCE assinado não pode ser alterado.' using errcode = '42501';
    end if;
    if new.status = 'signed' then
      raise exception 'O TCE fica "assinado" com o envio do documento assinado (T016).' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'INSERT' and v_role = 'student' and new.status <> 'draft' then
    raise exception 'TCE novo começa como rascunho.' using errcode = '42501';
  end if;

  -- T014: "gerado" só pela função de geração (que também grava o snapshot).
  if not v_generating then
    if new.status = 'generated' and (tg_op = 'INSERT' or old.status is distinct from 'generated') then
      raise exception 'O TCE fica "gerado" pelo botão de gerar o documento.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and v_role = 'student' and new.status is distinct from old.status then
      raise exception 'O status do TCE é definido pelo sistema.' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.tce_documents_derive() from public, anon, authenticated;

------------------------------------------------------------------------------
-- generate_tce(case): confere, congela e devolve os dados do documento
--
-- - Pendências são conferidas aqui (o front só antecipa a mesma lista).
-- - student_snapshot (RN-IMP-08) é gravado uma única vez, na 1ª geração; reemissões
--   usam a cópia gravada, mesmo que o cadastro ou os dados complementares mudem.
-- - company_snapshot e os campos do TCE são da versão atual enquanto o TCE não está
--   assinado (o aluno pode corrigir a concedente e gerar de novo); depois de assinado
--   nada muda e a reemissão devolve exatamente o que foi gravado.
------------------------------------------------------------------------------
create function public.generate_tce(p_case uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tce     public.tce_documents;
  v_company public.companies;
  v_inst    public.institution_settings;
  v_student jsonb;
  v_missing text[] := '{}';
begin
  if not (public.is_case_owner(p_case) or public.is_case_coordinator(p_case)) then
    raise exception 'Processo não encontrado.' using errcode = '42501';
  end if;

  select * into v_tce from public.tce_documents where case_id = p_case for update;
  if not found then
    raise exception 'Este processo ainda não tem TCE.' using errcode = 'P0002';
  end if;

  select * into v_inst from public.institution_settings;
  if not found then
    raise exception 'Os dados da Fatec para o bloco de assinatura não estão configurados — avise a coordenação de estágio.'
      using errcode = 'P0002';
  end if;

  if v_tce.status = 'signed' then
    if v_tce.student_snapshot is null or v_tce.company_snapshot is null then
      raise exception 'Este TCE foi marcado como assinado sem ter sido gerado pelo sistema.' using errcode = '23514';
    end if;
  else
    select * into v_company from public.companies where id = v_tce.company_id;

    -- Mesmos rótulos de missingForGeneration (src/features/tce/tceData.ts).
    if btrim(coalesce(v_company.legal_name, '')) = '' then v_missing := v_missing || 'Nome da concedente'::text; end if;
    if btrim(coalesce(v_company.tax_id_value, '')) = '' then v_missing := v_missing || 'Número do documento da concedente'::text; end if;
    if btrim(coalesce(v_company.address, '')) = '' then v_missing := v_missing || 'Endereço da concedente'::text; end if;
    if btrim(coalesce(v_company.address_district, '')) = '' then v_missing := v_missing || 'Bairro da concedente'::text; end if;
    if btrim(coalesce(v_company.address_zip, '')) = '' then v_missing := v_missing || 'CEP da concedente'::text; end if;
    if btrim(coalesce(v_company.address_city, '')) = '' then v_missing := v_missing || 'Cidade da concedente'::text; end if;
    if btrim(coalesce(v_company.address_state, '')) = '' then v_missing := v_missing || 'UF da concedente'::text; end if;
    if btrim(coalesce(v_company.legal_rep_name, '')) = '' then v_missing := v_missing || 'Nome do representante legal'::text; end if;
    if btrim(coalesce(v_company.legal_rep_role, '')) = '' then v_missing := v_missing || 'Cargo do representante legal'::text; end if;
    if btrim(coalesce(v_company.legal_rep_cpf, '')) = '' then v_missing := v_missing || 'CPF do representante legal'::text; end if;
    if v_tce.work_start is null then v_missing := v_missing || 'Horário de entrada'::text; end if;
    if v_tce.work_end is null then v_missing := v_missing || 'Horário de saída'::text; end if;
    if v_tce.break_start is null then v_missing := v_missing || 'Início do intervalo'::text; end if;
    if v_tce.break_end is null then v_missing := v_missing || 'Fim do intervalo'::text; end if;
    if v_tce.last_weekday is null then v_missing := v_missing || 'Dias da semana'::text; end if;
    if v_tce.weekly_hours is null then v_missing := v_missing || 'Horas semanais'::text; end if;
    if v_tce.start_date is null then v_missing := v_missing || 'Início da vigência'::text; end if;
    if v_tce.end_date is null then v_missing := v_missing || 'Fim da vigência'::text; end if;
    if btrim(coalesce(v_tce.insurance_policy_number, '')) = '' then v_missing := v_missing || 'Número da apólice de seguro'::text; end if;
    if btrim(coalesce(v_tce.insurance_company, '')) = '' then v_missing := v_missing || 'Seguradora'::text; end if;
    if v_tce.annex_type in ('A', 'B') and v_tce.monthly_stipend is null then
      v_missing := v_missing || 'Valor da bolsa-estágio'::text;
    end if;

    -- RN-IMP-08: cópia do cadastro + dados complementares, só na 1ª geração.
    if v_tce.student_snapshot is null then
      select jsonb_build_object(
               'ra', r.ra, 'full_name', r.full_name, 'social_name', r.social_name, 'cpf', r.cpf, 'rg', r.rg,
               'birth_date', r.birth_date, 'nationality', r.nationality, 'birthplace', r.birthplace, 'sex', r.sex,
               'email_institutional', r.email_institutional, 'email1', r.email1, 'email2', r.email2,
               'phone1', r.phone1, 'phone2', r.phone2, 'course', r.course, 'semester', r.semester,
               'address_street', d.address_street, 'address_district', d.address_district,
               'address_city', d.address_city, 'address_state', d.address_state, 'address_zip', d.address_zip,
               'preferred_phone', d.preferred_phone, 'preferred_email', d.preferred_email)
        into v_student
        from public.internship_cases c
        join public.profiles p on p.id = c.student_id
        join public.student_roster r on r.ra = p.ra
        left join public.student_profile_details d on d.profile_id = c.student_id
       where c.id = p_case;
      if v_student is null then
        raise exception 'Cadastro do aluno não encontrado na planilha da secretaria.' using errcode = 'P0002';
      end if;
      if btrim(coalesce(v_student ->> 'rg', '')) = '' then v_missing := v_missing || 'RG do aluno (cadastro da secretaria)'::text; end if;
      if btrim(coalesce(v_student ->> 'course', '')) = '' then v_missing := v_missing || 'Curso do aluno (cadastro da secretaria)'::text; end if;
      if btrim(coalesce(v_student ->> 'address_street', '')) = '' then v_missing := v_missing || 'Endereço do aluno'::text; end if;
      if btrim(coalesce(v_student ->> 'address_city', '')) = '' then v_missing := v_missing || 'Cidade do aluno'::text; end if;
    end if;

    if cardinality(v_missing) > 0 then
      raise exception 'Faltam dados para gerar o TCE: %.', array_to_string(v_missing, '; ') using errcode = '23514';
    end if;

    perform set_config('app.tce_generation', 'on', true);
    update public.tce_documents t
       set student_snapshot = coalesce(t.student_snapshot, v_student),
           company_snapshot = to_jsonb(v_company) - 'created_by' - 'created_at' - 'updated_at',
           generated_at     = coalesce(t.generated_at, now()),
           status           = case when t.status = 'draft' then 'generated' else t.status end
     where t.id = v_tce.id
    returning * into v_tce;
    perform set_config('app.tce_generation', 'off', true);
  end if;

  return jsonb_build_object(
    'annex_type', v_tce.annex_type,
    'company_tax_id_type', v_tce.company_tax_id_type,
    'status', v_tce.status,
    'generated_at', v_tce.generated_at,
    'student', v_tce.student_snapshot,
    'company', v_tce.company_snapshot,
    'tce', to_jsonb(v_tce) - 'student_snapshot' - 'company_snapshot' - 'created_at' - 'updated_at',
    'institution', jsonb_build_object(
      'unit_coordinator_name', v_inst.unit_coordinator_name,
      'unit_coordinator_cpf', v_inst.unit_coordinator_cpf,
      'unit_coordinator_email', v_inst.unit_coordinator_email,
      'signature_place', v_inst.signature_place)
  );
end;
$$;

revoke all on function public.generate_tce(uuid) from public, anon;
grant execute on function public.generate_tce(uuid) to authenticated;
