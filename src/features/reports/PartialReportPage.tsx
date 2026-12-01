import { useEffect, useMemo, useRef, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { HelpTip } from '../../lib/HelpTip.tsx'
import { PartialReportGuide } from '../guides/PartialReportGuide.tsx'
import { useOwnRoster } from '../student/studentData.ts'
import { periodLabel, useCase, useCourseRule, type CourseRule } from '../cases/casesData.ts'
import { fmtDate, todayIso, useTce } from '../tce/tceData.ts'
import {
  REPORT_STATUS_LABEL,
  buildReportBlob,
  discardReport,
  downloadReport,
  emptyActivity,
  fetchReportDocumentData,
  isEditableReport,
  maxHoursInPeriod,
  reportFormSchema,
  reportMissing,
  saveReport,
  submitReport,
  toReportForm,
  usePartialReport,
  type PartialReportRecord,
  type ReportContext,
  type ReportForm,
} from './reportsData.ts'
import { PARTIAL_REPORT_HELP as HELP } from './partialReportHelp.ts'

/** T031: Relatório de Atividades Parcial do aluno (`relatorios/novo` cria o rascunho). */
export function PartialReportPage() {
  const { id: caseId, reportId } = useParams()
  const isNew = reportId === 'novo'
  const { profile } = useAuth()
  const kase = useCase(caseId)
  const tce = useTce(caseId)
  const report = usePartialReport(isNew ? undefined : reportId)
  const roster = useOwnRoster(profile?.ra)
  const rule = useCourseRule(roster.isPending ? undefined : (roster.data?.course ?? null))

  if (kase.isPending || tce.isPending || rule.isPending || (!isNew && report.isPending)) return <p>Carregando…</p>
  if (kase.error || tce.error || rule.error || report.error) return <p role="alert" className="error">Não foi possível carregar o relatório.</p>
  if (!kase.data || (!isNew && !report.data)) return <p>Relatório não encontrado.</p>
  if (!kase.data.valid_start_date) {
    return (
      <>
        <h1>Relatório de Atividades Parcial</h1>
        <p className="notice">
          O relatório parcial fica disponível com o estágio em andamento: TCE e PAE assinados.
        </p>
        <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
      </>
    )
  }

  const ctx: ReportContext = {
    validStart: kase.data.valid_start_date,
    today: todayIso(),
    tceEnd: kase.data.current_end_date ?? tce.data?.end_date ?? null,
    weeklyHours: tce.data?.weekly_hours ?? null,
    periodCount: rule.data.period_count,
  }
  return (
    <ReportFormView
      key={report.data?.id ?? 'novo'}
      caseId={caseId!}
      record={report.data ?? null}
      ctx={ctx}
      rule={rule.data}
      defaultPeriod={kase.data.student_period}
    />
  )
}

function ReportFormView(props: {
  caseId: string
  record: PartialReportRecord | null
  ctx: ReportContext
  rule: CourseRule
  defaultPeriod: number | null
}) {
  const { caseId, record, ctx, rule } = props
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const schema = useMemo(() => reportFormSchema(ctx), [ctx])
  const [showMirror, setShowMirror] = useState(false)
  const mirrorRef = useRef<HTMLElement>(null)

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<ReportForm>({ resolver: zodResolver(schema), defaultValues: toReportForm(record, props.defaultPeriod), mode: 'onTouched' })
  const acts = useFieldArray({ control, name: 'activities' })
  const values = useWatch({ control }) as ReportForm

  useEffect(() => {
    if (record) reset(toReportForm(record, props.defaultPeriod))
  }, [record, props.defaultPeriod, reset])
  useEffect(() => {
    if (showMirror) mirrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showMirror])

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['partial-reports', caseId] })
    queryClient.invalidateQueries({ queryKey: ['partial-report', record?.id] })
  }
  const save = useMutation({
    mutationFn: (f: ReportForm) => saveReport(caseId, record, f),
    onSuccess: (id) => {
      refresh()
      if (!record) navigate(`/aluno/processos/${caseId}/relatorios/${id}`, { replace: true })
    },
  })
  const submit = useMutation({ mutationFn: () => submitReport(record!.id), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadReport(record!.id), onSettled: refresh })
  const discard = useMutation({
    mutationFn: () => discardReport(record!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['partial-reports', caseId] })
      navigate(`/aluno/processos/${caseId}`)
    },
  })

  const status = record?.status
  const editable = isEditableReport(status)
  const missing = reportMissing(values)
  const ready = !!record && missing.length === 0
  const max =
    values.period_start && values.period_end && ctx.weeklyHours && values.period_end >= values.period_start
      ? maxHoursInPeriod(ctx.weeklyHours, values.period_start, values.period_end)
      : null
  const err = (msg?: string) => msg && <span className="error">{msg}</span>
  const area = (name: keyof ReportForm & keyof typeof HELP, label: string, hint?: string) => (
    <label>
      <span>
        {label} <HelpTip topic={HELP[name]} />
        {hint && <span className="muted small"> {hint}</span>}
      </span>
      <textarea rows={4} {...register(name)} />
    </label>
  )

  return (
    <div className="tce-layout">
      {status === 'approved' && record && <PartialReportGuide caseId={caseId} reportId={record.id} />}
      <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
        <h1>Relatório de Atividades Parcial</h1>
        <p className="muted">
          Cada relatório cobre um período de até 6 meses, sem repetir período de outro relatório. Início válido do
          estágio: {fmtDate(ctx.validStart)}.
        </p>
        {status === 'changes_requested' && record?.review_note && (
          <div className="notice" role="status">
            <strong>O coordenador de estágio pediu correção:</strong>
            <p>{record.review_note}</p>
          </div>
        )}
        {status === 'submitted' && <p className="notice">Enviado para análise em {fmtDate(record!.submitted_at!)}.</p>}
        {status === 'approved' && (
          <p className="success">Relatório aprovado pelo coordenador de estágio: já pode imprimir. Siga o passo a passo acima.</p>
        )}
        {status === 'delivered' && (
          <p className="success">
            Relatório entregue na Secretaria{record?.delivered_on ? ` em ${fmtDate(record.delivered_on)}` : ''}.
          </p>
        )}

        <fieldset disabled={!editable}>
          <legend>Período</legend>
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
              De
              <input type="date" min={ctx.validStart} max={ctx.today} {...register('period_start')} />
              {err(errors.period_start?.message)}
            </label>
            <label>
              Até
              <input type="date" min={ctx.validStart} max={ctx.today} {...register('period_end')} />
              {err(errors.period_end?.message)}
            </label>
            <label>
              <span>
                Horas estagiadas <HelpTip topic={HELP.hours_logged} />
              </span>
              <input inputMode="numeric" {...register('hours_logged')} />
              {err(errors.hours_logged?.message)}
            </label>
          </div>
          {max !== null && <p className="muted small">Máximo pelo TCE neste período: {max} horas.</p>}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Início do estágio</legend>
          {area('hiring', 'Como aconteceu sua contratação')}
          {area('schedule_progress', 'Desenvolvimento do seu cronograma de estágio')}
          {area('preparation', 'Sua preparação para o início do estágio')}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>
            Atividades desenvolvidas no período <HelpTip topic={HELP.activities} />
          </legend>
          {acts.fields.map((field, idx) => (
            <div key={field.id} className="card">
              <label>
                Atividade {idx + 1}
                <input {...register(`activities.${idx}.activity`)} />
              </label>
              <label>
                Comentário
                <textarea rows={2} {...register(`activities.${idx}.comment`)} />
              </label>
              {acts.fields.length > 1 && (
                <button type="button" className="secondary" onClick={() => acts.remove(idx)}>
                  Remover atividade {idx + 1}
                </button>
              )}
            </div>
          ))}
          {acts.fields.length < 30 && (
            <button type="button" className="secondary" onClick={() => acts.append({ ...emptyActivity })}>
              Adicionar atividade
            </button>
          )}
        </fieldset>

        <fieldset disabled={!editable}>
          <legend>Reflexão</legend>
          {area('difficulties', 'Dificuldades encontradas e como foram solucionadas')}
          {area(
            'course_knowledge',
            'Aplicação dos conhecimentos das disciplinas do curso',
            '(relacione às atividades e especifique a contribuição de cada disciplina)',
          )}
          {area('new_tools', 'Contato com novas ferramentas, técnicas ou métodos', '(se não houve, escreva “Não houve”)')}
          <label>
            Outros comentários (opcional)
            <textarea rows={4} {...register('other_comments')} />
          </label>
        </fieldset>

        {save.error && <p role="alert" className="error">Não foi possível salvar: {save.error.message}</p>}
        {save.isSuccess && !isDirty && <p className="success">Rascunho salvo.</p>}
        <div className="actions">
          {editable && (
            <button type="submit" disabled={save.isPending || (!isDirty && !!record)}>
              {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
            </button>
          )}
          {record && status === 'draft' && !record.submitted_at && (
            <button type="button" className="secondary" onClick={() => discard.mutate()} disabled={discard.isPending}>
              Descartar rascunho
            </button>
          )}
          <Link to={`/aluno/processos/${caseId}`}>Voltar ao processo</Link>
        </div>
        {discard.error && <p role="alert" className="error">{discard.error.message}</p>}
      </form>

      <aside className="card checklist" aria-live="polite">
        <h2>Situação do relatório</h2>
        <p className="small">
          <strong>{REPORT_STATUS_LABEL[status ?? 'draft']}</strong>
        </p>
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
        {editable && ready && (
          <>
            {isDirty ? (
              <p className="notice small">Salve o rascunho antes de enviar.</p>
            ) : (
              <p className="success small">Tudo preenchido. Confira o espelho e envie para análise.</p>
            )}
            <button type="button" className="primary" onClick={() => submit.mutate()} disabled={isDirty || submit.isPending}>
              {submit.isPending ? 'Enviando…' : 'Enviar para análise'}
            </button>
            {submit.error && <p role="alert" className="error">Não foi possível enviar: {submit.error.message}</p>}
          </>
        )}
        {(status === 'approved' || status === 'delivered') && (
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
                Imprima 1 via, assine e colha a rubrica, a assinatura e os carimbos do supervisor (passo a passo acima). A
                data da declaração da empresa sai em branco, para preencher à mão.
              </p>
            )}
          </>
        )}
        {record && (!editable || (ready && !isDirty)) && (
          <button type="button" className="secondary" onClick={() => setShowMirror((v) => !v)}>
            {showMirror ? 'Fechar o espelho' : 'Ver o espelho do relatório'}
          </button>
        )}
      </aside>

      {showMirror && record && (
        <section className="mirror-section" ref={mirrorRef}>
          <h2>Espelho do relatório</h2>
          <DocxMirror
            queryKey={['report-mirror', record.id, record.updated_at]}
            fetchData={() => fetchReportDocumentData(record.id)}
            buildBlob={async (d) => (await buildReportBlob(d)).blob}
            label="Espelho do relatório parcial"
          />
        </section>
      )}
    </div>
  )
}
