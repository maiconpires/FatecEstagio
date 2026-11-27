import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { UFS, useOwnRoster, useProfileDetails } from '../student/studentData.ts'
import { ANNEX_LABEL, TAX_ID_LABEL, annexFor } from '../cases/annex.ts'
import { useCase } from '../cases/casesData.ts'
import { officialCourseName } from './tceDocument.ts'
import {
  TCE_STATUS_LABEL,
  dailyMinutes,
  emptyTceForm,
  formatMinutes,
  generateTceDocument,
  generationBlockers,
  missingForGeneration,
  todayIso,
  weeklyHoursNote,
  saveTce,
  tceFormSchema,
  toForm,
  useTce,
  type TceForm,
} from './tceData.ts'

/** T015: dados da concedente e do TCE, com o que falta para gerar o documento. */
export function TcePage() {
  const { id: caseId } = useParams()
  const { profile } = useAuth()
  const kase = useCase(caseId)
  const tce = useTce(caseId)
  const roster = useOwnRoster(profile?.ra)
  const details = useProfileDetails(profile!.id)
  const queryClient = useQueryClient()

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<TceForm>({ resolver: zodResolver(tceFormSchema), defaultValues: emptyTceForm })

  useEffect(() => {
    if (tce.data) reset(toForm(tce.data))
  }, [tce.data, reset])

  const values = useWatch({ control }) as TceForm
  const annex = tce.data?.annex_type ?? (kase.data ? annexFor(kase.data.is_mandatory, kase.data.is_paid) : null)
  const paid = annex === 'A' || annex === 'B'
  const signed = tce.data?.status === 'signed'

  const save = useMutation({
    mutationFn: (f: TceForm) => saveTce(caseId!, tce.data ?? null, f, annex),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tce', caseId] })
      queryClient.invalidateQueries({ queryKey: ['case', caseId] })
      queryClient.invalidateQueries({ queryKey: ['my-cases'] })
    },
  })

  const generate = useMutation({
    mutationFn: () => generateTceDocument(caseId!, tce.data!),
    // Também em erro: a geração pode ter gravado o status antes de o download falhar.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['tce', caseId] })
      queryClient.invalidateQueries({ queryKey: ['my-cases'] })
    },
  })

  if (kase.isPending || tce.isPending) return <p>Carregando…</p>
  if (kase.error || tce.error) return <p role="alert" className="error">Não foi possível carregar o TCE.</p>
  if (!kase.data || kase.data.modality !== 'conventional') return <p>Processo não encontrado.</p>

  const missing = missingForGeneration(values, annex)
  // Depois da 1ª geração os dados do aluno ficam congelados no TCE (RN-IMP-08).
  const frozen = !!tce.data?.generated_at
  const course = roster.data?.course
  const studentMissing = frozen
    ? []
    : ([
        !roster.data?.rg && 'Seu RG (vem do cadastro da secretaria — procure a secretaria)',
        !course && 'Seu curso (vem do cadastro da secretaria — procure a secretaria)',
        course && !officialCourseName(course) && `O curso “${course}” ainda não tem nome oficial no sistema — avise a coordenação de estágio`,
        !details.data?.address_street && 'Seu endereço (em “Meus dados”)',
        !details.data?.address_city && 'Sua cidade (em “Meus dados”)',
      ].filter(Boolean) as string[])
  // TCE assinado só é reemitido com o que foi gravado: a data não bloqueia.
  const blockers = signed ? [] : generationBlockers(values, todayIso())
  const ready = !!tce.data && missing.length === 0 && studentMissing.length === 0 && blockers.length === 0
  const hoursNote = weeklyHoursNote(values)
  const daily = dailyMinutes(values)
  const err = (k: keyof TceForm) => errors[k] && <span className="error">{errors[k]?.message}</span>

  return (
    <div className="tce-layout">
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <h1>Termo de Compromisso de Estágio</h1>
        {annex && <p className="muted">{ANNEX_LABEL[annex]}</p>}
        {signed && <p className="notice">Este TCE já foi assinado e não pode mais ser alterado.</p>}

        <fieldset disabled={signed}>
          <legend>Concedente (empresa ou pessoa onde será o estágio)</legend>
          <label>
            Nome / razão social
            <input {...register('legal_name')} />
            {err('legal_name')}
          </label>
          <div className="row">
            <label>
              Tipo de inscrição
              <select {...register('tax_id_type')}>
                {(['cnpj', 'cpf', 'crea'] as const).map((t) => (
                  <option key={t} value={t} disabled={paid && t !== 'cnpj'}>
                    {TAX_ID_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grow">
              Número
              <input {...register('tax_id_value')} inputMode="numeric" />
              {err('tax_id_value')}
            </label>
          </div>
          {paid && (
            <p className="muted small">
              Estágio remunerado: o modelo oficial é só para concedente com CNPJ. Se não for o seu caso, procure a
              coordenação de estágio.
            </p>
          )}
          <label>
            Endereço (logradouro e número)
            <input {...register('address')} />
          </label>
          <div className="row">
            <label className="grow">
              Bairro
              <input {...register('address_district')} />
            </label>
            <label>
              CEP
              <input {...register('address_zip')} inputMode="numeric" placeholder="00000-000" />
              {err('address_zip')}
            </label>
          </div>
          <div className="row">
            <label className="grow">
              Cidade
              <input {...register('address_city')} />
            </label>
            <label>
              UF
              <select {...register('address_state')}>
                <option value="">—</option>
                {UFS.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="row">
            <label className="grow">
              Telefone
              <input {...register('phone')} type="tel" />
            </label>
            <label className="grow">
              E-mail
              <input {...register('email')} type="email" />
              {err('email')}
            </label>
          </div>
          <label>
            Site (opcional)
            <input {...register('website')} />
          </label>
        </fieldset>

        <fieldset disabled={signed}>
          <legend>Representante legal da concedente (quem assina o TCE)</legend>
          <label>
            Nome
            <input {...register('legal_rep_name')} />
          </label>
          <div className="row">
            <label className="grow">
              Cargo ou função
              <input {...register('legal_rep_role')} />
            </label>
            <label>
              CPF
              <input {...register('legal_rep_cpf')} inputMode="numeric" placeholder="000.000.000-00" />
              {err('legal_rep_cpf')}
            </label>
          </div>
        </fieldset>

        <fieldset disabled={signed}>
          <legend>Jornada</legend>
          <div className="row">
            <label>
              Entrada
              <input type="time" {...register('work_start')} />
            </label>
            <label>
              Saída
              <input type="time" {...register('work_end')} />
              {err('work_end')}
            </label>
            <label>
              Intervalo — início
              <input type="time" {...register('break_start')} />
              {err('break_start')}
            </label>
            <label>
              Intervalo — fim
              <input type="time" {...register('break_end')} />
              {err('break_end')}
            </label>
          </div>
          <div className="row">
            <label>
              Dias
              <select {...register('last_weekday')}>
                <option value="">—</option>
                <option value="fri">2ª a 6ª feira</option>
                <option value="sat">2ª a sábado</option>
              </select>
            </label>
            <label>
              Horas semanais
              <input {...register('weekly_hours')} inputMode="numeric" />
              {err('weekly_hours')}
            </label>
          </div>
          {daily !== null && (
            <p className="muted small">
              {formatMinutes(daily)} de atividade por dia (máx. 6h). Em
              períodos de avaliação, a carga horária deve ser reduzida pelo menos à metade (RN-TCE-05).
            </p>
          )}
          {hoursNote && <p className="notice small">{hoursNote}</p>}
        </fieldset>

        <fieldset disabled={signed}>
          <legend>Vigência{paid ? ', bolsa' : ''} e seguro</legend>
          <div className="row">
            <label>
              Início
              <input type="date" {...register('start_date')} />
            </label>
            <label>
              Término
              <input type="date" {...register('end_date')} />
              {err('end_date')}
            </label>
            {paid && (
              <label>
                Bolsa mensal (R$)
                <input {...register('monthly_stipend')} inputMode="decimal" placeholder="1.200,00" />
                {err('monthly_stipend')}
              </label>
            )}
          </div>
          <p className="muted small">Até 2 anos na mesma concedente, exceto estagiário com deficiência (RN-TCE-04).</p>
          <div className="row">
            <label className="grow">
              Nº da apólice de seguro contra acidentes pessoais
              <input {...register('insurance_policy_number')} />
            </label>
            <label className="grow">
              Seguradora
              <input {...register('insurance_company')} />
            </label>
          </div>
        </fieldset>

        {save.error && (
          <p role="alert" className="error">
            Não foi possível salvar: {save.error.message}
          </p>
        )}
        {save.isSuccess && !isDirty && <p className="success">Rascunho salvo.</p>}
        <div className="actions">
          <button type="submit" disabled={signed || save.isPending || (!isDirty && !!tce.data)}>
            {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
          </button>
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </div>
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Para gerar o TCE</h2>
        {tce.data && (
          <p className="small">
            Situação: <strong>{TCE_STATUS_LABEL[tce.data.status]}</strong>
            {frozen && ` — gerado pela 1ª vez em ${new Date(tce.data.generated_at!).toLocaleDateString('pt-BR')}`}
          </p>
        )}
        {ready ? (
          <>
            {isDirty ? (
              <p className="notice small">Salve o rascunho antes de gerar o documento.</p>
            ) : (
              <p className="success">Tudo preenchido.</p>
            )}
            <button type="button" onClick={() => generate.mutate()} disabled={isDirty || generate.isPending}>
              {generate.isPending ? 'Gerando…' : frozen ? 'Gerar o TCE novamente (.docx)' : 'Gerar o TCE (.docx)'}
            </button>
            {generate.error && (
              <p role="alert" className="error">
                Não foi possível gerar: {generate.error.message}
              </p>
            )}
            {generate.isSuccess && (
              <p className="success small">
                Documento baixado. Confira os dados, imprima e colete as assinaturas.
              </p>
            )}
            {!frozen && (
              <p className="muted small">
                Ao gerar, seus dados pessoais (nome, RG, endereço, curso) ficam gravados neste TCE: uma nova geração
                usa os mesmos dados, mesmo que você altere “Meus dados” depois.
              </p>
            )}
            {frozen && !signed && (
              <p className="muted small">
                Corrigiu algo da concedente ou da jornada? Salve e gere de novo. Seus dados pessoais continuam os da 1ª
                geração.
              </p>
            )}
          </>
        ) : (
          <>
            {blockers.length > 0 && (
              <ul>
                {blockers.map((b) => (
                  <li key={b} className="error">
                    {b}
                  </li>
                ))}
              </ul>
            )}
            {missing.length > 0 && (
              <>
                <p className="muted small">Falta preencher:</p>
                <ul>
                  {missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </>
            )}
            {studentMissing.length > 0 && (
              <>
                <p className="muted small">Seus dados:</p>
                <ul>
                  {studentMissing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
                <Link to="/aluno/dados">Completar meus dados</Link>
              </>
            )}
          </>
        )}
      </aside>
    </div>
  )
}
