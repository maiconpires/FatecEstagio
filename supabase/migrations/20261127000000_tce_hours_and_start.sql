-- T014 (ajustes após conferir o primeiro TCE gerado):
-- 1. Horas semanais não podem passar do que o horário informado permite
--    (horas por dia, sem o intervalo, × dias da semana): o TCE impresso diz "das X às
--    Y, de 2ª a 6ª/sábado, perfazendo N horas semanais", então a conta tem de fechar.
-- 2. generate_tce recusa vigência começando antes de hoje (constitution §4: o estágio
--    não pode começar antes da assinatura do TCE). Só vale para gerar; o rascunho
--    pode ser salvo com qualquer data, e TCE assinado continua sendo reemitido.

alter table public.tce_documents
  add constraint tce_documents_weekly_vs_daily check (
    weekly_hours is null or work_start is null or work_end is null or last_weekday is null
    or weekly_hours * 60 <= (
         extract(epoch from (work_end - work_start))
         - coalesce(extract(epoch from (break_end - break_start)), 0)
       ) / 60 * case last_weekday when 'sat' then 6 else 5 end
  );

-- Mesma função de 20261126000000_tce_generation, com a checagem da vigência.
create or replace function public.generate_tce(p_case uuid)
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

    -- constitution §4: o estágio não começa antes da assinatura do TCE, que é impresso
    -- com a data de hoje — vigência começando no passado seria retroativa.
    if v_tce.start_date < (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'O início da vigência (%) já passou: o estágio só pode começar depois da assinatura do TCE. Ajuste a vigência e gere de novo.',
        to_char(v_tce.start_date, 'DD/MM/YYYY') using errcode = '23514';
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
