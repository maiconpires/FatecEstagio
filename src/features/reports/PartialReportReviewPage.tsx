import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { CaseStudentContact } from '../coordinator/ContactLinks.tsx'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import { useCase } from '../cases/casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import {
  REPORT_STATUS_LABEL,
  buildReportBlob,
  downloadReport,
  fetchReportDocumentData,
  registerReportSigned,
  reviewReport,
  usePartialReport,
} from './reportsData.ts'

/** T031: o coordenador analisa o espelho do relatório parcial e aprova ou pede correção. */
export function PartialReportReviewPage() {
  const { id: caseId, reportId } = useParams()
  const report = usePartialReport(reportId)
  const kase = useCase(caseId)
  // Processo encerrado/rescindido: os documentos não mudam mais (trava no banco).
  const caseClosed = ['completed', 'terminated_early'].includes(kase.data?.status ?? '')
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [signedOn, setSignedOn] = useState(todayIso())

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['partial-report', reportId] })
    queryClient.invalidateQueries({ queryKey: ['partial-reports', caseId] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-queue'] })
  }
  const approve = useMutation({ mutationFn: () => reviewReport(reportId!, 'approve'), onSuccess: refresh })
  const requestChanges = useMutation({
    mutationFn: () => reviewReport(reportId!, 'request_changes', reason),
    onSuccess: () => {
      setReason('')
      refresh()
    },
  })
  const sign = useMutation({ mutationFn: () => registerReportSigned(reportId!, signedOn), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadReport(reportId!), onSettled: refresh })

  if (report.isPending) return <p>Carregando…</p>
  if (report.error) return <p role="alert" className="error">Não foi possível carregar o relatório.</p>
  if (!report.data) return <p>Relatório não encontrado.</p>

  const r = report.data
  const busy = approve.isPending || requestChanges.isPending || sign.isPending
  const actionError = approve.error ?? requestChanges.error ?? sign.error

  return (
    <>
      <p>
        <Link to={`/coordenador/processos/${caseId}`}>← Processo</Link> ·{' '}
        <Link to={`/coordenador/processos/${caseId}/tce`}>TCE</Link> ·{' '}
        <Link to={`/coordenador/processos/${caseId}/pae`}>PAE</Link>
      </p>
      <h1>Relatório de Atividades Parcial</h1>
      <CaseStudentContact caseId={caseId} showName />
      {r.period_start && r.period_end && (
        <p className="muted">
          Período de {fmtDate(r.period_start)} a {fmtDate(r.period_end)} · {r.hours_logged} horas
        </p>
      )}

      <div className="tce-layout">
        <section>
          <h2>Espelho</h2>
          <DocxMirror
            queryKey={['report-mirror', r.id, r.updated_at]}
            fetchData={() => fetchReportDocumentData(r.id)}
            buildBlob={async (d) => (await buildReportBlob(d)).blob}
            label="Espelho do relatório parcial"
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
          {r.status === 'changes_requested' && r.review_note && (
            <p className="small">
              Correção pedida: <em>{r.review_note}</em>
            </p>
          )}

          {r.status === 'submitted' && (
            <button type="button" className="primary" onClick={() => approve.mutate()} disabled={busy}>
              {approve.isPending ? 'Aprovando…' : 'Aprovar o relatório'}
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
                Relatório assinado entregue — data da assinatura
                <input type="date" value={signedOn} max={todayIso()} onChange={(e) => setSignedOn(e.target.value)} />
              </label>
              <button type="submit" disabled={busy || !signedOn}>
                {sign.isPending ? 'Registrando…' : 'Registrar relatório assinado'}
              </button>
              <p className="muted small">
                Confira antes: assinaturas do aluno e do supervisor, carimbos da empresa e do supervisor, data da declaração
                e rubricas em todas as páginas, menos a das assinaturas. Depois de assinado, o relatório não é mais reaberto.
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

      <CaseDocuments caseId={caseId!} canUpload={caseAcceptsDocuments(kase.data?.status)} />
    </>
  )
}
