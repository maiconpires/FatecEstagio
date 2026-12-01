import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { useOwnRoster } from '../student/studentData.ts'
import { periodLabel, useCase, useCourseRule, type CourseRule } from '../cases/casesData.ts'
import { fmtDate, todayIso, useTce } from '../tce/tceData.ts'
import { openDocument, useCaseDocuments } from '../documents/documentsData.ts'
import { FinalReportGuide } from '../guides/FinalReportGuide.tsx'
import { HelpTip } from '../../lib/HelpTip.tsx'
import { hoursWarning } from './finalReportDocument.ts'
import { FINAL_REPORT_HELP as HELP } from './finalReportHelp.ts'
import { REPORT_STATUS_LABEL, isEditableReport, usePartialReports } from './reportsData.ts'
import {
  buildFinalReportBlob,
  downloadFinalReport,
  fetchFinalReportData,
  finalReportBlockers,
  finalReportMissing,
  finalReportSchema,
  saveFinalReport,
  setOrgChart,
  submitFinalReport,
  toFinalForm,
  useFinalReport,
  type FinalReportContext,
  type FinalReportForm,
  type FinalReportRecord,
} from './finalReportsData.ts'

/** T033: Relatório Final de Estágio do aluno. */
export function FinalReportPage() {
  const { id: caseId } = useParams()
  const { profile } = useAuth()
  const kase = useCase(caseId)
  const tce = useTce(caseId)
  const report = useFinalReport(caseId)
  const roster = useOwnRoster(profile?.ra)
  const rule = useCourseRule(roster.isPending ? undefined : (roster.data?.course ?? null))
  const partials = usePartialReports(caseId)

  if (kase.isPending || tce.isPending || report.isPending || rule.isPending || partials.isPending) return <p>Carregando…</p>
  if (kase.error || tce.error || report.error || rule.error || partials.error) return <p role="alert" className="error">Não foi possível carregar o relatório.</p>
  if (!kase.data || !tce.data) return <p>Processo não encontrado.</p>
  if (!kase.data.valid_start_date) {
    return (
      <>
        <h1>Relatório Final de Estágio</h1>
        <p className="notice">O relatório final fica disponível com o estágio em andamento: TCE e PAE assinados.</p>
        <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
      </>
    )
  }
  // RN-RF-02: só entram os parciais aprovados ou assinados.
  const counted = partials.data.filter((r) => r.status === 'approved' || r.status === 'signed')
  const ctx: FinalReportContext = {
    validStart: kase.data.valid_start_date,
    tceEnd: kase.data.current_end_date ?? tce.data.end_date!,
    weeklyHours: tce.data.weekly_hours,
    periodCount: rule.data.period_count,
    partialHours: counted.reduce((sum, r) => sum + (r.hours_logged ?? 0), 0),
    lastPartialEnd: counted.reduce<string | null>((last, r) => (r.period_end && (!last || r.period_end > last) ? r.period_end : last), null),
  }
  const pendingPartials = partials.data.filter((r) => r.status === 'submitted' || r.status === 'changes_requested').length
  return (
    <FinalReportView
      caseId={caseId!}
      record={report.data}
      ctx={ctx}
      rule={rule.data}
      defaultPeriod={kase.data.student_period}
      pendingPartials={pendingPartials}
    />
  )
}

function FinalReportView(props: {
  caseId: string
  record: FinalReportRecord | null
  ctx: FinalReportContext
  rule: CourseRule
  defaultPeriod: number | null
  pendingPartials: number
}) {
  const { caseId, record, ctx, rule } = props
  const queryClient = useQueryClient()
  const schema = useMemo(() => finalReportSchema(ctx), [ctx])
  const [showMirror, setShowMirror] = useState(false)
  const mirrorRef = useRef<HTMLElement>(null)
  const orgInput = useRef<HTMLInputElement>(null)
  const docs = useCaseDocuments(caseId)
  const orgDoc = docs.data?.find((d) => d.id === record?.org_chart_document_id) ?? null
  // Mesmos dados do espelho: RN-RF-01 e checagem de horas (RN-RF-02).
  const info = useQuery({
    queryKey: ['final-mirror', record?.id, record?.updated_at],
    enabled: !!record,
    queryFn: () => fetchFinalReportData(record!.id),
  })

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<FinalReportForm>({ resolver: zodResolver(schema), defaultValues: toFinalForm(record, props.defaultPeriod), mode: 'onTouched' })
  const values = useWatch({ control }) as FinalReportForm

  useEffect(() => {
    if (record) reset(toFinalForm(record, props.defaultPeriod))
  }, [record, props.defaultPeriod, reset])
  useEffect(() => {
    if (showMirror) mirrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showMirror])

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['final-report', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case-documents', caseId] })
  }
  const save = useMutation({ mutationFn: (f: FinalReportForm) => saveFinalReport(caseId, record, f), onSuccess: refresh })
  const upload = useMutation({
    mutationFn: (file: File) => setOrgChart(record!, file, orgDoc),
    onSuccess: () => {
      if (orgInput.current) orgInput.current.value = ''
      refresh()
    },
  })
  const submit = useMutation({ mutationFn: () => submitFinalReport(record!.id), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadFinalReport(record!.id), onSettled: refresh })

  const status = record?.status
  const editable = isEditableReport(status)
  const missing = finalReportMissing(values, !!record?.org_chart_document_id)
  const today = todayIso()
  const ended = !!values.period_end && values.period_end <= today
  const rf01 = info.data?.rf01
  const rf01Blocked = !!info.data && (!info.data.pae_approved || (!rf01!.short_internship && !rf01!.has_approved_partial))
  const blockers = finalReportBlockers(values, ctx, props.pendingPartials)
  const ready = !!record && missing.length === 0 && ended && !rf01Blocked && blockers.length === 0
  const warning = info.data && !isDirty ? hoursWarning(record?.total_hours ?? null, info.data.hours_check) : null
  const err = (msg?: string) => msg && <span className="error">{msg}</span>
  const area = (name: keyof FinalReportForm & keyof typeof HELP, label: string, hint?: string) => (
    <label>
      <span>
        {label} <HelpTip topic={HELP[name]} />
        {hint && <span className="muted small"> {hint}</span>}
      </span>
      <textarea rows={5} {...register(name)} />
    </label>
  )

  return (
    <div className="tce-layout">
      {status === 'approved' && <FinalReportGuide caseId={caseId} />}
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <h1>Relatório Final de Estágio</h1>
        <p className="muted">
          Empresa, departamento e supervisor vêm do TCE e do PAE. O período começa no início válido do estágio (
          {fmtDate(ctx.validStart)}).
        </p>
        {status === 'changes_requested' && record?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{record.review_note}</p>
          </div>
        )}
        {status === 'submitted' && <p className="notice">Enviado para análise em {fmtDate(record!.submitted_at!)}.</p>}
        {status === 'approved' && <p className="success">Relatório final aprovado: já pode imprimir. Siga o passo a passo acima.</p>}
        {status === 'signed' && (
          <p className="success">
            Relatório final assinado entregue na Secretaria{record?.signed_on ? ` em ${fmtDate(record.signed_on)}` : ''}. Falta
            só o coordenador registrar a avaliação e encerrar o estágio.
          </p>
        )}

        <fieldset disabled={!editable}>
          <legend>Identificação</legend>
          <div className="row">
            <label>
              {rule.period_kind === 'year' ? 'Ano' : 'Semestre'} que você está cursando
              <select {...register('student_period')}>
                <option value="">—</option>
                {Array.from({ length: rule.period_count }, (_, k) => k + 1).map((n) => (
                  <option key={n} value={n}>
                    {periodLabel(n, rule.period_kind)}
                  </option>
                ))}
              </select>
              {err(errors.student_period?.message)}
            </label>
            <label>
              <span>
                Término do estágio <HelpTip topic={HELP.period_end} />
              </span>
              <input type="date" min={ctx.validStart} max={ctx.tceEnd} {...register('period_end')} />
              {err(errors.period_end?.message)}
            </label>
            <label>
              <span>
                Total de horas <HelpTip topic={HELP.total_hours} />
              </span>
              <input inputMode="numeric" {...register('total_hours')} />
              {err(errors.total_hours?.message)}
              {!errors.total_hours && ctx.partialHours > 0 && (
                <span className="muted small">Os relatórios parciais aprovados somam {ctx.partialHours} h.</span>
              )}
            </label>
          </div>
          <label>
            <span>
              Nome do Coordenador de Curso <HelpTip topic={HELP.course_coordinator_name} />
            </span>
            <input {...register('course_coordinator_name')} />
          </label>
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Introdução</legend>
          {area('company_history', 'Histórico da empresa', '(evolução e principais atividades)')}
          {area('main_products', 'Principais produtos desenvolvidos')}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Análise da estrutura organizacional (para empresa privada)</legend>
          <p className="muted small">Se a concedente não for empresa privada, escreva “Não se aplica” e explique.</p>
          {area('company_objectives', 'Objetivos da empresa', '(função social, onde pretende chegar, “selo verde”)')}
          {area('company_mission', 'Política e missão da empresa')}
          {area('economic_sector', 'Setor econômico', '(e as principais características do setor)')}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Caracterização da área de estágio</legend>
          <div>
            <span className="label">
              Organograma da área (imagem JPG ou PNG) <HelpTip topic={HELP.org_chart} />
            </span>
            {orgDoc ? (
              <p className="small">
                {orgDoc.file_name}{' '}
                <button type="button" className="secondary" onClick={() => openDocument(orgDoc).catch(() => undefined)}>
                  Abrir
                </button>
              </p>
            ) : (
              <p className="muted small">Nenhuma imagem enviada.</p>
            )}
            {record ? (
              <input
                ref={orgInput}
                type="file"
                accept="image/png,image/jpeg"
                disabled={!editable || upload.isPending}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) upload.mutate(f)
                }}
              />
            ) : (
              <p className="muted small">Salve o rascunho para enviar a imagem.</p>
            )}
            {upload.isPending && <p className="small">Enviando…</p>}
            {upload.error && <p role="alert" className="error">Não foi possível enviar: {upload.error.message}</p>}
          </div>
          {area('area_functions', 'Principais funções da área', '(funcionalidade e atividades da área)')}
          {area('related_courses', 'Disciplinas cursadas relacionadas ao estágio')}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Metodologias utilizadas</legend>
          {area('equipment', 'Equipamentos e descrição do seu manejo')}
          {area('other_descriptions', 'Outras descrições necessárias (opcional)')}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Atividades, sugestões e conclusão</legend>
          {area('activities_description', 'Atividades desenvolvidas no estágio', '(análises, visitas técnicas, outras atividades — seja claro)')}
          {area('suggestions', 'Sugestões para o seu curso na Fatec')}
          {area('conclusion', 'Conclusão', '(progressos obtidos com o estágio)')}
        </fieldset>

        {save.error && <p role="alert" className="error">Não foi possível salvar: {save.error.message}</p>}
        {save.isSuccess && !isDirty && <p className="success">Rascunho salvo.</p>}
        <div className="actions">
          {editable && (
            <button type="submit" disabled={save.isPending || (!isDirty && !!record)}>
              {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </div>
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Situação do relatório</h2>
        <p className="small">
          <strong>{REPORT_STATUS_LABEL[status ?? 'draft']}</strong>
        </p>
        {info.data && !info.data.pae_approved && <p className="error small">O relatório final exige o PAE aprovado.</p>}
        {rf01 && !rf01.short_internship && !rf01.has_approved_partial && (
          <p className="error small">
            Antes do relatório final é preciso ter ao menos um relatório parcial aprovado (só estágios de até 6 meses
            dispensam).
          </p>
        )}
        {rf01?.short_internship && <p className="muted small">Estágio de até 6 meses: dispensa o relatório parcial.</p>}
        {warning && <p className="notice small">{warning}</p>}
        {editable && blockers.length > 0 && (
          <ul className="error small" role="alert">
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
        {editable && missing.length > 0 && (
          <>
            <p className="muted small">Falta preencher:</p>
            <ul>
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </>
        )}
        {editable && !record && <p className="muted small">Salve o rascunho para começar.</p>}
        {editable && values.period_end && !ended && (
          <p className="muted small">Você pode preencher agora; o envio fica liberado depois de {fmtDate(values.period_end)}.</p>
        )}
        {editable && ready && (
          <>
            {isDirty && <p className="notice small">Salve o rascunho antes de enviar.</p>}
            <button type="button" className="primary" onClick={() => submit.mutate()} disabled={isDirty || submit.isPending}>
              {submit.isPending ? 'Enviando…' : 'Enviar para análise'}
            </button>
            {submit.error && <p role="alert" className="error">Não foi possível enviar: {submit.error.message}</p>}
          </>
        )}
        {(status === 'approved' || status === 'signed') && (
          <>
            <button
              type="button"
              className={status === 'approved' ? 'primary' : 'secondary'}
              onClick={() => download.mutate()}
              disabled={download.isPending}
            >
              {download.isPending ? 'Gerando…' : 'Baixar o relatório para imprimir (.docx)'}
            </button>
            {download.error && <p role="alert" className="error">Não foi possível gerar: {download.error.message}</p>}
            {status === 'approved' && (
              <p className="muted small">
                Imprima 1 via, rubrique todas as folhas com o supervisor, encaderne e entregue na Secretaria junto com a
                avaliação de desempenho (passo a passo acima). Os anexos (materiais produzidos no estágio) vão junto, no
                papel.
              </p>
            )}
          </>
        )}
        {record && (!editable || (missing.length === 0 && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho do relatório'}
          </button>
        )}
      </aside>

      {showMirror && record && (
        <section className="mirror-section" ref={mirrorRef}>
          <h2>Espelho do relatório final</h2>
          <DocxMirror
            queryKey={['final-mirror', record.id, record.updated_at]}
            fetchData={() => fetchFinalReportData(record.id)}
            buildBlob={async (d) => (await buildFinalReportBlob(d)).blob}
            label="Espelho do relatório final"
          />
        </section>
      )}
    </div>
  )
}
