import { useState } from 'react'
import { CaseStudentContact } from '../coordinator/ContactLinks.tsx'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { ANNEX_LABEL, CASE_STATUS_LABEL } from '../cases/annex.ts'
import { TceMirror } from './TceMirror.tsx'
import { useCase } from '../cases/casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import {
  TCE_STATUS_LABEL,
  downloadTce,
  fetchTceDocumentData,
  fmtDate,
  registerTceSigned,
  reviewTce,
  todayIso,
  useReviewEvents,
  useTce,
  type TceStatus,
} from './tceData.ts'

// O histórico é do processo todo: identifica de que documento é cada evento.
const EVENT_SUBJECT: Record<string, string> = {
  tce_documents: 'TCE: ',
  pae_documents: 'PAE: ',
  partial_reports: 'Relatório parcial: ',
  final_reports: 'Relatório final: ',
  performance_evaluations: 'Avaliação da empresa: ',
  tce_amendments: 'Termo aditivo: ',
  tce_terminations: 'Rescisão: ',
  internship_cases: 'Processo: ',
}

// Eventos do TCE e do processo (os demais documentos usam os mesmos nomes de status).
const EVENT_LABEL: Record<string, string> = {
  ...TCE_STATUS_LABEL,
  ...CASE_STATUS_LABEL,
}

/**
 * T016: o coordenador analisa o espelho do TCE e aprova (libera a impressão) ou pede
 * correção com motivo; depois registra a entrega do TCE assinado (spec §8, 2026-11-27).
 */
export function TceReviewPage() {
  const { id: caseId } = useParams()
  const tce = useTce(caseId)
  const events = useReviewEvents(caseId)
  const kase = useCase(caseId)
  // Processo encerrado/rescindido: os documentos não mudam mais (trava no banco).
  const caseClosed = ['completed', 'terminated_early'].includes(kase.data?.status ?? '')
  // Nome/RA para o cabeçalho: os mesmos dados do espelho.
  const header = useQuery({
    queryKey: ['tce-mirror', caseId, tce.data?.updated_at],
    enabled: !!tce.data,
    queryFn: () => fetchTceDocumentData(caseId!),
  })
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [signedOn, setSignedOn] = useState(todayIso())

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['tce', caseId] })
    queryClient.invalidateQueries({ queryKey: ['review-events', caseId] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-queue'] })
    queryClient.invalidateQueries({ queryKey: ['pae', caseId] })
  }
  const approve = useMutation({ mutationFn: () => reviewTce(caseId!, 'approve'), onSuccess: refresh })
  const requestChanges = useMutation({
    mutationFn: () => reviewTce(caseId!, 'request_changes', reason),
    onSuccess: () => {
      setReason('')
      refresh()
    },
  })
  const sign = useMutation({ mutationFn: () => registerTceSigned(caseId!, signedOn), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadTce(caseId!, tce.data!), onSettled: refresh })

  if (tce.isPending) return <p>Carregando…</p>
  if (tce.error) return <p role="alert" className="error">Não foi possível carregar o TCE.</p>
  if (!tce.data) return <p>Este processo ainda não tem TCE.</p>

  const t = tce.data
  const status: TceStatus = t.status
  const student = header.data?.student
  const busy = approve.isPending || requestChanges.isPending || sign.isPending
  const actionError = approve.error ?? requestChanges.error ?? sign.error

  return (
    <>
      <p>
        <Link to={`/coordenador/processos/${caseId}`}>← Processo</Link> ·{' '}
        <Link to={`/coordenador/processos/${caseId}/pae`}>PAE deste processo</Link>
      </p>
      <h1>TCE {student ? `— ${student.full_name}` : ''}</h1>
      <p className="muted">
        {student && <>RA {student.ra} · </>}
        {ANNEX_LABEL[t.annex_type]}
      </p>
      <CaseStudentContact caseId={caseId} />

      <div className="tce-layout">
        <section>
          <h2>Espelho</h2>
          {status === 'draft' || status === 'changes_requested' ? (
            <p className="muted">
              O TCE está com o aluno ({TCE_STATUS_LABEL[status].toLowerCase()}). O espelho abaixo mostra os dados atuais,
              ainda não enviados.
            </p>
          ) : (
            <p className="muted small">Documento como será impresso (dados enviados pelo aluno; data de hoje na assinatura).</p>
          )}
          <TceMirror caseId={caseId!} version={t.updated_at} />
        </section>

        <aside className="card checklist" aria-live="polite">
          <h2>Situação</h2>
          <p>
            <strong>{TCE_STATUS_LABEL[status]}</strong>
          </p>
          {t.submitted_at && <p className="small">Enviado em {fmtDate(t.submitted_at)}</p>}
          {t.approved_at && <p className="small">Aprovado em {fmtDate(t.approved_at)}</p>}
          {t.signed_on && <p className="small">Assinado em {fmtDate(t.signed_on)}</p>}
          {status === 'changes_requested' && t.review_note && (
            <p className="small">
              Correção pedida: <em>{t.review_note}</em>
            </p>
          )}

          {status === 'submitted' && (
            <button type="button" className="primary" onClick={() => approve.mutate()} disabled={busy}>
              {approve.isPending ? 'Aprovando…' : 'Aprovar — liberar a impressão'}
            </button>
          )}

          {caseClosed && <p className="muted small">Processo encerrado: o documento não pode mais ser alterado.</p>}
          {!caseClosed && (status === 'submitted' || status === 'approved') && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                requestChanges.mutate()
              }}
            >
              <label>
                {status === 'approved' ? 'Reabrir pedindo correção — motivo' : 'Pedir correção — motivo'}
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={4}
                  placeholder="Ex.: confira o endereço da concedente e suba a cópia da apólice."
                />
              </label>
              <button type="submit" className="secondary" disabled={busy || reason.trim() === ''}>
                {requestChanges.isPending ? 'Enviando…' : 'Pedir correção ao aluno'}
              </button>
            </form>
          )}

          {status === 'approved' && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                sign.mutate()
              }}
            >
              <label>
                TCE assinado entregue — data da assinatura
                <input type="date" value={signedOn} max={todayIso()} onChange={(e) => setSignedOn(e.target.value)} />
              </label>
              <button type="submit" disabled={busy || !signedOn}>
                {sign.isPending ? 'Registrando…' : 'Registrar TCE assinado'}
              </button>
              <p className="muted small">O processo passa a “Arquivado temporariamente” até o fim do estágio.</p>
            </form>
          )}

          {actionError && (
            <p role="alert" className="error">
              {actionError.message}
            </p>
          )}

          {(status === 'approved' || status === 'signed') && (
            <>
              <button type="button" className="secondary" onClick={() => download.mutate()} disabled={download.isPending}>
                {download.isPending ? 'Gerando…' : 'Baixar o .docx'}
              </button>
              {download.error && (
                <p role="alert" className="error">
                  {download.error.message}
                </p>
              )}
            </>
          )}

          <h3>Histórico</h3>
          {events.data && events.data.length === 0 && <p className="muted small">Nenhuma movimentação ainda.</p>}
          <ul className="small">
            {events.data?.map((e) => (
              <li key={e.id}>
                {new Date(e.created_at).toLocaleString('pt-BR')} — {EVENT_SUBJECT[e.subject_table] ?? ''}
                {EVENT_LABEL[e.from_status ?? ''] ?? e.from_status} → {EVENT_LABEL[e.to_status] ?? e.to_status}
                {e.reason && <> · “{e.reason}”</>}
              </li>
            ))}
          </ul>
        </aside>
      </div>

      <CaseDocuments caseId={caseId!} canUpload={caseAcceptsDocuments(kase.data?.status)} />
    </>
  )
}
