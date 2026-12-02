import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { CaseStudentContact } from '../coordinator/ContactLinks.tsx'
import { fmtDate, todayIso, useTce } from '../tce/tceData.ts'
import { useCase } from '../cases/casesData.ts'
import { PaeMirror } from './PaeMirror.tsx'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import { PAE_STATUS_LABEL, downloadPae, registerPaeSigned, reviewPae, usePae } from './paeData.ts'

/** T017: o coordenador analisa o espelho do PAE e aprova ou pede correção (RN-PAE-03). */
export function PaeReviewPage() {
  const { id: caseId } = useParams()
  const pae = usePae(caseId)
  const tce = useTce(caseId)
  const kase = useCase(caseId)
  // Processo encerrado/rescindido: os documentos não mudam mais (trava no banco).
  const caseClosed = ['completed', 'terminated_early'].includes(kase.data?.status ?? '')
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [signedOn, setSignedOn] = useState(todayIso())

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['pae', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
    queryClient.invalidateQueries({ queryKey: ['review-events', caseId] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-queue'] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-processes'] })
  }
  const approve = useMutation({ mutationFn: () => reviewPae(caseId!, 'approve'), onSuccess: refresh })
  const requestChanges = useMutation({
    mutationFn: () => reviewPae(caseId!, 'request_changes', reason),
    onSuccess: () => {
      setReason('')
      refresh()
    },
  })
  const sign = useMutation({ mutationFn: () => registerPaeSigned(caseId!, signedOn), onSuccess: refresh })
  const download = useMutation({ mutationFn: () => downloadPae(caseId!), onSettled: refresh })

  if (pae.isPending || tce.isPending) return <p>Carregando…</p>
  if (pae.error) return <p role="alert" className="error">Não foi possível carregar o PAE.</p>
  if (!pae.data) return <p>Este processo ainda não tem PAE.</p>

  const p = pae.data
  const tceOk = tce.data?.status === 'approved' || tce.data?.status === 'signed'
  const tceSigned = tce.data?.status === 'signed'
  const busy = approve.isPending || requestChanges.isPending || sign.isPending
  const actionError = approve.error ?? requestChanges.error ?? sign.error
  const validStart = kase.data?.valid_start_date

  return (
    <>
      <p>
        <Link to={`/coordenador/processos/${caseId}`}>← Processo</Link> ·{' '}
        <Link to={`/coordenador/processos/${caseId}/tce`}>TCE deste processo</Link>
      </p>
      <h1>Plano de Atividades de Estágio (PAE)</h1>
      <CaseStudentContact caseId={caseId} showName />

      <div className="tce-layout">
        <section>
          <h2>Espelho</h2>
          {!tceOk && (
            <p className="notice small">
              O TCE deste processo ainda não está aprovado: o espelho mostra os dados atuais do TCE.
            </p>
          )}
          <PaeMirror caseId={caseId!} version={`${p.updated_at}|${tce.data?.updated_at ?? ''}`} />
        </section>

        <aside className="card checklist" aria-live="polite">
          <h2>Situação</h2>
          <p>
            <strong>{PAE_STATUS_LABEL[p.status]}</strong>
          </p>
          {p.submitted_at && <p className="small">Enviado em {fmtDate(p.submitted_at)}</p>}
          {p.approved_at && <p className="small">Aprovado em {fmtDate(p.approved_at)}</p>}
          {p.signed_on && <p className="small">Assinado em {fmtDate(p.signed_on)}</p>}
          <p className="small">
            Início válido para a carga horária (RN-PAE-01):{' '}
            <strong>{validStart ? fmtDate(validStart) : 'ainda não definido'}</strong>
          </p>
          {!validStart && (
            <p className="muted small">
              É definido com o TCE e o PAE assinados: a data mais tardia entre a assinatura do PAE e o início da
              vigência.
            </p>
          )}
          {p.status === 'changes_requested' && p.review_note && (
            <p className="small">
              Correção pedida: <em>{p.review_note}</em>
            </p>
          )}

          {p.status === 'submitted' && tceOk && (
            <button type="button" className="primary" onClick={() => approve.mutate()} disabled={busy}>
              {approve.isPending ? 'Aprovando…' : 'Aprovar o PAE'}
            </button>
          )}
          {p.status === 'submitted' && !tceOk && (
            <p className="muted small">Aprove o TCE deste processo para poder aprovar o PAE.</p>
          )}

          {caseClosed && <p className="muted small">Processo encerrado: o documento não pode mais ser alterado.</p>}
          {!caseClosed && (p.status === 'submitted' || p.status === 'approved') && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                requestChanges.mutate()
              }}
            >
              <label>
                {p.status === 'approved' ? 'Reabrir pedindo correção — motivo' : 'Reprovar / pedir correção — motivo'}
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} />
              </label>
              <button type="submit" className="secondary" disabled={busy || reason.trim() === ''}>
                {requestChanges.isPending ? 'Enviando…' : 'Pedir correção ao aluno'}
              </button>
            </form>
          )}

          {!caseClosed && p.status === 'approved' && tceSigned && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                sign.mutate()
              }}
            >
              <label>
                PAE assinado entregue — data da assinatura
                <input type="date" value={signedOn} max={todayIso()} onChange={(e) => setSignedOn(e.target.value)} />
              </label>
              <button type="submit" disabled={busy || !signedOn}>
                {sign.isPending ? 'Registrando…' : 'Registrar PAE assinado'}
              </button>
              <p className="muted small">Define o início válido para a carga horária (RN-PAE-01).</p>
            </form>
          )}
          {!caseClosed && p.status === 'approved' && !tceSigned && (
            <p className="muted small">Registre o TCE assinado para poder registrar o PAE assinado.</p>
          )}

          {actionError && (
            <p role="alert" className="error">
              {actionError.message}
            </p>
          )}

          {(p.status === 'approved' || p.status === 'signed') && (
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
        </aside>
      </div>

      <CaseDocuments caseId={caseId!} canUpload={caseAcceptsDocuments(kase.data?.status)} />
    </>
  )
}
