import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { CaseStudentContact } from '../coordinator/ContactLinks.tsx'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import { useCase } from '../cases/casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import { hoursWarning } from './finalReportDocument.ts'
import { REPORT_STATUS_LABEL, daysBetween } from './reportsData.ts'
import { EVALUATION_FORM_ID, EvaluationPanel } from './EvaluationPanel.tsx'
import { useCompanyEvaluation } from './evaluationData.ts'
import {
  buildFinalReportBlob,
  downloadFinalReport,
  fetchFinalReportData,
  registerFinalReportSigned,
  reviewFinalReport,
  useFinalReport,
} from './finalReportsData.ts'

/** T033: o coordenador analisa o espelho do relatório final e aprova ou pede correção. */
export function FinalReportReviewPage() {
  const { id: caseId } = useParams()
  const report = useFinalReport(caseId)
  const kase = useCase(caseId)
  // Processo encerrado/rescindido: os documentos não mudam mais (trava no banco).
  const caseClosed = ['completed', 'terminated_early'].includes(kase.data?.status ?? '')
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [signedOn, setSignedOn] = useState(todayIso())
  const r = report.data
  const evaluation = useCompanyEvaluation(caseId)
  const info = useQuery({
    queryKey: ['final-mirror', r?.id, r?.updated_at],
    enabled: !!r,
    queryFn: () => fetchFinalReportData(r!.id),
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['final-report', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-queue'] })
  }
  const approve = useMutation({ mutationFn: () => reviewFinalReport(r!.id, 'approve'), onSuccess: refresh })
  const requestChanges = useMutation({
    mutationFn: () => reviewFinalReport(r!.id, 'request_changes', reason),
    onSuccess: () => {
      setReason('')
      refresh()
    },
  })
  const sign = useMutation({ mutationFn: () => registerFinalReportSigned(r!.id, signedOn), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadFinalReport(r!.id), onSettled: refresh })

  if (report.isPending) return <p>Carregando…</p>
  if (report.error) return <p role="alert" className="error">Não foi possível carregar o relatório.</p>
  if (!r) return <p>Este processo ainda não tem relatório final.</p>

  const busy = approve.isPending || requestChanges.isPending || sign.isPending
  const actionError = approve.error ?? requestChanges.error ?? sign.error
  const warning = info.data ? hoursWarning(r.total_hours, info.data.hours_check) : null
  const early = info.data && r.period_end ? daysBetween(r.period_end, info.data.tce_end_date) : 0

  return (
    <>
      <p>
        <Link to={`/coordenador/processos/${caseId}`}>← Processo</Link> ·{' '}
        <Link to={`/coordenador/processos/${caseId}/tce`}>TCE</Link> ·{' '}
        <Link to={`/coordenador/processos/${caseId}/pae`}>PAE</Link>
      </p>
      <h1>Relatório Final de Estágio</h1>
      <CaseStudentContact caseId={caseId} showName />
      {info.data && r.period_end && (
        <p className="muted">
          Período de {fmtDate(info.data.valid_start_date)} a {fmtDate(r.period_end)} · {r.total_hours} horas declaradas ·{' '}
          {info.data.hours_check.partial_hours} h nos relatórios parciais aprovados
        </p>
      )}
      {early > 0 && info.data && (
        <p className="notice small">
          O aluno informa o término {early} dia(s) antes do fim da vigência ({fmtDate(info.data.tce_end_date)}): estágio
          encerrado por carga horária cumprida, sem rescisão. Confira se as horas fecham a carga exigida.
        </p>
      )}

      <div className="tce-layout">
        <section>
          <h2>Espelho</h2>
          <DocxMirror
            queryKey={['final-mirror', r.id, r.updated_at]}
            fetchData={() => fetchFinalReportData(r.id)}
            buildBlob={async (d) => (await buildFinalReportBlob(d)).blob}
            label="Espelho do relatório final"
          />
        </section>

        <aside className="card checklist" aria-live="polite">
          <h2>Situação</h2>
          <p>
            <strong>{REPORT_STATUS_LABEL[r.status]}</strong>
          </p>
          {r.submitted_at && <p className="small">Enviado em {fmtDate(r.submitted_at)}</p>}
          {r.approved_at && <p className="small">Aprovado em {fmtDate(r.approved_at)}</p>}
          {r.signed_on && <p className="small">Assinado em {fmtDate(r.signed_on)}</p>}
          {r.status === 'signed' && !caseClosed && evaluation.isSuccess && !evaluation.data && (
            <div className="notice small" role="status">
              <p>
                <strong>Falta registrar a avaliação da empresa.</strong> Sem ela o estágio não pode ser encerrado: o relatório
                assinado e a avaliação são registros separados.
              </p>
              <button
                type="button"
                className="secondary"
                onClick={() => document.getElementById(EVALUATION_FORM_ID)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              >
                Ir para o registro da avaliação
              </button>
            </div>
          )}
          {r.status === 'signed' && !caseClosed && evaluation.data && (
            <p className="success small">Avaliação da empresa registrada: falta apenas encerrar o estágio.</p>
          )}
          {info.data?.rf01.short_internship && <p className="muted small">Estágio de até 6 meses: dispensa relatório parcial.</p>}
          {warning && <p className="notice small">RN-RF-02: {warning}</p>}
          {r.status === 'changes_requested' && r.review_note && (
            <p className="small">
              Correção pedida: <em>{r.review_note}</em>
            </p>
          )}

          {r.status === 'submitted' && (
            <button type="button" className="primary" onClick={() => approve.mutate()} disabled={busy}>
              {approve.isPending ? 'Aprovando…' : 'Aprovar o relatório final'}
            </button>
          )}
          {caseClosed && <p className="muted small">Processo encerrado: o documento não pode mais ser alterado.</p>}
          {!caseClosed && (r.status === 'submitted' || r.status === 'approved') && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                requestChanges.mutate()
              }}
            >
              <label>
                {r.status === 'approved' ? 'Reabrir pedindo correção — motivo' : 'Reprovar / pedir correção — motivo'}
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} />
              </label>
              <button type="submit" className="secondary" disabled={busy || reason.trim() === ''}>
                {requestChanges.isPending ? 'Enviando…' : 'Pedir correção ao aluno'}
              </button>
            </form>
          )}
          {!caseClosed && r.status === 'approved' && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                sign.mutate()
              }}
            >
              <label>
                Relatório final assinado entregue — data da entrega
                <input type="date" value={signedOn} max={todayIso()} onChange={(e) => setSignedOn(e.target.value)} />
              </label>
              <button type="submit" disabled={busy || !signedOn}>
                {sign.isPending ? 'Registrando…' : 'Registrar relatório final assinado'}
              </button>
              <p className="muted small">
                Confira antes: relatório encadernado, rubricado em todas as folhas pelo aluno e pelo supervisor, e a
                avaliação de desempenho (solta) em papel timbrado, assinada e carimbada pela empresa. O estágio só pode ser
                encerrado depois deste registro. Depois de assinado, o relatório final não é mais reaberto.
              </p>
            </form>
          )}
          {actionError && <p role="alert" className="error">{actionError.message}</p>}
          {(r.status === 'approved' || r.status === 'signed') && (
            <>
              <button type="button" className="secondary" onClick={() => download.mutate()} disabled={download.isPending}>
                {download.isPending ? 'Gerando…' : 'Baixar o .docx'}
              </button>
              {download.error && <p role="alert" className="error">{download.error.message}</p>}
            </>
          )}
        </aside>
      </div>

      {kase.data && <EvaluationPanel kase={kase.data} role="coordinator" />}

      <CaseDocuments caseId={caseId!} canUpload={caseAcceptsDocuments(kase.data?.status)} />
    </>
  )
}
