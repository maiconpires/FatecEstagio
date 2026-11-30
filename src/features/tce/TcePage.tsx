import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { maskCep, maskCnpj, maskCpf, maskMoney, maskPhone, withMask, withUpper } from '../../lib/masks.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments, useCaseDocuments } from '../documents/documentsData.ts'
import { UFS, useOwnRoster, useProfileDetails } from '../student/studentData.ts'
import { ANNEX_LABEL, TAX_ID_LABEL, annexFor } from '../cases/annex.ts'
import { useCase } from '../cases/casesData.ts'
import { officialCourseName } from './tceDocument.ts'
import { TceMirror } from './TceMirror.tsx'
import {
  TCE_STATUS_LABEL,
  dailyMinutes,
  downloadTce,
  emptyTceForm,
  fmtDate,
  formatMinutes,
  generationBlockers,
  isEditableTce,
  missingForGeneration,
  submitTce,
  todayIso,
  saveTce,
  weeklyFromSchedule,
  tceFormSchema,
  toForm,
  useTce,
  type TceForm,
} from './tceData.ts'

/**
 * T015/T016: aluno preenche o TCE, confere o espelho e envia para análise; depois da
 * aprovação do coordenador, baixa o .docx para imprimir (spec §8, 2026-11-27).
 */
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
  } = useForm<TceForm>({
    resolver: zodResolver(tceFormSchema),
    defaultValues: emptyTceForm,
    // Valida ao sair do campo (e daí em diante a cada digitação), não só ao salvar.
    mode: 'onTouched',
  })

  useEffect(() => {
    if (tce.data) reset(toForm(tce.data))
  }, [tce.data, reset])

  const values = useWatch({ control }) as TceForm
  const annex = tce.data?.annex_type ?? (kase.data ? annexFor(kase.data.is_mandatory, kase.data.is_paid) : null)
  const paid = annex === 'A' || annex === 'B'
  const status = tce.data?.status
  const editable = isEditableTce(status)
  const [showMirror, setShowMirror] = useState(false)
  const mirrorRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (showMirror) mirrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showMirror])
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tce', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
    queryClient.invalidateQueries({ queryKey: ['my-cases'] })
  }

  const docs = useCaseDocuments(caseId)
  const save = useMutation({
    mutationFn: (f: TceForm) => saveTce(caseId!, tce.data ?? null, f, annex),
    onSuccess: refresh,
  })
  const submit = useMutation({ mutationFn: () => submitTce(caseId!), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadTce(caseId!, tce.data!), onSettled: refresh })

  if (kase.isPending || tce.isPending) return <p>Carregando…</p>
  if (kase.error || tce.error) return <p role="alert" className="error">Não foi possível carregar o TCE.</p>
  if (!kase.data || kase.data.modality !== 'conventional') return <p>Processo não encontrado.</p>

  const missing = missingForGeneration(values, annex)
  // spec §8 (2026-11-28): a cópia da apólice é obrigatória para enviar (conferido no banco).
  const hasPolicy = (docs.data ?? []).some((d) => d.kind === 'insurance_copy')
  const attachmentMissing = editable && docs.isSuccess && !hasPolicy ? ['Cópia da apólice de seguro (anexe abaixo)'] : []
  // Fora do rascunho/correção, os dados do aluno são os da cópia enviada (RN-IMP-08).
  const course = roster.data?.course
  const studentMissing = !editable
    ? []
    : ([
        !roster.data?.rg && 'Seu RG (vem do cadastro da secretaria — procure a secretaria)',
        !course && 'Seu curso (vem do cadastro da secretaria — procure a secretaria)',
        course && !officialCourseName(course) && `O curso “${course}” ainda não tem nome oficial no sistema — avise a coordenação de estágio`,
        !details.data?.address_street && 'Seu endereço (em “Meus dados”)',
        !details.data?.address_city && 'Sua cidade (em “Meus dados”)',
      ].filter(Boolean) as string[])
  const blockers = editable ? generationBlockers(values, todayIso()) : []
  const ready =
    !!tce.data && missing.length === 0 && studentMissing.length === 0 && blockers.length === 0 && attachmentMissing.length === 0
  const weekly = weeklyFromSchedule(values)
  const taxMask = values.tax_id_type === 'cnpj' ? maskCnpj : values.tax_id_type === 'cpf' ? maskCpf : (v: string) => v
  const daily = dailyMinutes(values)
  const err = (k: keyof TceForm) => errors[k] && <span className="error">{errors[k]?.message}</span>
  // O PAE abre depois do TCE salvo (mesma regra da página do processo).
  const toCase = <Link to={`/aluno/processos/${caseId}`}>← Voltar ao processo</Link>
  const toPae = tce.data && <Link to={`/aluno/processos/${caseId}/pae`}>Ir para o PAE →</Link>

  return (
    <div className="tce-layout">
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <nav className="page-nav" aria-label="Navegação do processo">
          {toCase}
          {toPae}
        </nav>
        <h1>Termo de Compromisso de Estágio</h1>
        {annex && <p className="muted">{ANNEX_LABEL[annex]}</p>}
        {status === 'changes_requested' && tce.data?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{tce.data.review_note}</p>
            <p className="small">
              Corrija, salve e envie para análise de novo. Se o coordenador pediu algum documento,{' '}
              <Link to={`/aluno/processos/${caseId}`}>anexe na página do processo</Link>.
            </p>
          </div>
        )}
        {status === 'submitted' && (
          <p className="notice">
            Enviado para análise em {fmtDate(tce.data!.submitted_at!)}. Enquanto o coordenador analisa, o TCE não pode
            ser alterado.
          </p>
        )}
        {status === 'approved' && <p className="success">TCE aprovado pelo coordenador de estágio: já pode imprimir.</p>}
        {status === 'signed' && (
          <p className="notice">TCE assinado em {fmtDate(tce.data!.signed_on!)}. Não pode mais ser alterado.</p>
        )}

        <fieldset disabled={!editable}>
          <legend>Concedente (empresa ou pessoa onde será o estágio)</legend>
          <label>
            Nome / razão social
            <input {...withUpper(register('legal_name'))} />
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
              <input {...withMask(register('tax_id_value'), taxMask)} inputMode={values.tax_id_type === 'crea' ? 'text' : 'numeric'} />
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
            <input {...withUpper(register('address'))} />
          </label>
          <div className="row">
            <label className="grow">
              Bairro
              <input {...withUpper(register('address_district'))} />
            </label>
            <label>
              CEP
              <input {...withMask(register('address_zip'), maskCep)} inputMode="numeric" placeholder="00000-000" />
              {err('address_zip')}
            </label>
          </div>
          <div className="row">
            <label className="grow">
              Cidade
              <input {...withUpper(register('address_city'))} />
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
              Telefone (opcional)
              <input {...withMask(register('phone'), maskPhone)} type="tel" placeholder="(19) 3656-0000" />
            </label>
            <label className="grow">
              E-mail (opcional)
              <input {...register('email')} type="email" />
              {err('email')}
            </label>
          </div>
          <label>
            Site (opcional)
            <input {...register('website')} />
          </label>
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Representante legal da concedente (quem assina o TCE)</legend>
          <label>
            Nome
            <input {...withUpper(register('legal_rep_name'))} />
          </label>
          <div className="row">
            <label className="grow">
              Cargo ou função
              <input {...withUpper(register('legal_rep_role'))} />
            </label>
            <label>
              CPF
              <input {...withMask(register('legal_rep_cpf'), maskCpf)} inputMode="numeric" placeholder="000.000.000-00" />
              {err('legal_rep_cpf')}
            </label>
          </div>
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Jornada</legend>
          <div className="row">
            <label>
              Entrada
              <input type="time" {...register('work_start', { deps: ['work_end', 'last_weekday'] })} />
            </label>
            <label>
              Saída
              <input type="time" {...register('work_end', { deps: ['break_end', 'last_weekday'] })} />
              {err('work_end')}
            </label>
            <label>
              Intervalo — início (opcional)
              <input type="time" {...register('break_start', { deps: ['work_end', 'last_weekday'] })} />
              {err('break_start')}
            </label>
            <label>
              Intervalo — fim (opcional)
              <input type="time" {...register('break_end', { deps: ['work_end', 'last_weekday'] })} />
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
              {err('last_weekday')}
            </label>
            <div>
              <span className="label">Horas semanais</span>
              <p>
                <strong>{weekly !== null && weekly % 60 === 0 ? `${weekly / 60} horas` : '—'}</strong>
              </p>
            </div>
          </div>
          {daily !== null && (
            <p className="muted small">
              {formatMinutes(daily)} de atividade por dia (máx. 6h), sem o intervalo. As horas semanais são calculadas
              pelo horário e precisam fechar em horas inteiras (máx. 30). Em períodos de avaliação, a carga horária deve
              ser reduzida pelo menos à metade (RN-TCE-05).
            </p>
          )}
          <p className="muted small">
            O intervalo é opcional; se houver, informe início e fim (mínimo de 10 minutos). Sem intervalo, o TCE sai com
            “--h--” nesse trecho.
          </p>
        </fieldset>

        <fieldset disabled={!editable}>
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
                <input {...withMask(register('monthly_stipend'), maskMoney)} inputMode="numeric" placeholder="1.200,00" />
                {err('monthly_stipend')}
              </label>
            )}
          </div>
          {paid && (
            <p className="muted small">
              O modelo oficial não traz valor de auxílio-transporte: o TCE sai com “e auxílio transporte, conforme
              acordado entre as partes”.
            </p>
          )}
          <p className="muted small">Até 2 anos na mesma concedente, exceto estagiário com deficiência (RN-TCE-04).</p>
          <div className="row">
            <label className="grow">
              Nº da apólice de seguro contra acidentes pessoais
              <input {...withUpper(register('insurance_policy_number'))} />
            </label>
            <label className="grow">
              Seguradora
              <input {...withUpper(register('insurance_company'))} />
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
          {editable && (
            <button type="submit" disabled={save.isPending || (!isDirty && !!tce.data)}>
              {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          {toCase}
          {toPae}
        </div>
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Situação do TCE</h2>
        <p className="small">
          <strong>{TCE_STATUS_LABEL[status ?? 'draft']}</strong>
        </p>

        {editable && !ready && (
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
            {attachmentMissing.length > 0 && (
              <>
                <p className="muted small">Anexos:</p>
                <ul>
                  {attachmentMissing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </>
            )}
            {!tce.data && <p className="muted small">Salve o rascunho para começar.</p>}
          </>
        )}

        {editable && ready && (
          <>
            {isDirty ? (
              <p className="notice small">Salve o rascunho antes de enviar.</p>
            ) : (
              <p className="success small">Tudo preenchido. Confira o espelho e envie para o coordenador analisar.</p>
            )}
            <button type="button" className="primary" onClick={() => submit.mutate()} disabled={isDirty || submit.isPending}>
              {submit.isPending ? 'Enviando…' : 'Enviar para análise'}
            </button>
            <p className="muted small">
              Depois de enviar, você só altera o TCE se o coordenador pedir correção. Seus dados pessoais (nome, RG,
              endereço, curso) vão como estão agora em “Meus dados”.
            </p>
            {submit.error && (
              <p role="alert" className="error">
                Não foi possível enviar: {submit.error.message}
              </p>
            )}
          </>
        )}

        {(status === 'approved' || status === 'signed') && (
          <>
            <button type="button" className="primary" onClick={() => download.mutate()} disabled={download.isPending}>
              {download.isPending ? 'Gerando…' : 'Baixar o TCE para imprimir (.docx)'}
            </button>
            {download.error && (
              <p role="alert" className="error">
                Não foi possível gerar: {download.error.message}
              </p>
            )}
            {status === 'approved' && (
              <p className="muted small">
                Imprima 3 vias, assine e rubrique as páginas (menos a das assinaturas), colha a assinatura e o carimbo
                da empresa e a rubrica do supervisor, e entregue na Secretaria Acadêmica com o PAE e a cópia da
                apólice.{' '}
                <Link to={`/aluno/processos/${caseId}`}>Veja o passo a passo na página do processo</Link>.
              </p>
            )}
          </>
        )}

        {tce.data && (!editable || (ready && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho do TCE'}
          </button>
        )}
      </aside>

      {showMirror && tce.data && (
        <section className="mirror-section" ref={mirrorRef}>
          <h2>Espelho do TCE</h2>
          <p className="muted small">É o documento que será impresso, com a data de hoje no local da assinatura.</p>
          <TceMirror caseId={caseId!} version={tce.data.updated_at} />
        </section>
      )}
      <div className="mirror-section">
        <CaseDocuments
          caseId={caseId!}
          canUpload={caseAcceptsDocuments(kase.data.status)}
          lockedKinds={editable ? [] : ['insurance_copy']}
        />
      </div>
    </div>
  )
}
