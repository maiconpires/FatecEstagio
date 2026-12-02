import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { CaseStudentContact } from '../coordinator/ContactLinks.tsx'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { useCase } from '../cases/casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import { TERMINATION_REASONS, type ChangeContext, type ChangeStatus } from './changesDocument.ts'
import {
  CHANGE_STATUS_LABEL,
  buildAmendmentBlob,
  buildTerminationBlob,
  downloadAmendment,
  downloadTermination,
  fetchAmendmentData,
  fetchTerminationData,
  registerAmendmentSigned,
  registerTerminationSigned,
  reviewAmendment,
  reviewTermination,
  useAmendment,
  useTermination,
} from './changesData.ts'

type Reviewable = {
  id: string
  status: ChangeStatus
  review_note: string | null
  submitted_at: string | null
  approved_at: string | null
  signed_on: string | null
  updated_at: string
}

type Actions = {
  approve: () => Promise<unknown>
  requestChanges: (reason: string) => Promise<unknown>
  sign: (date: string) => Promise<unknown>
  download: () => Promise<unknown>
}

/** T041: o coordenador analisa o termo aditivo, aprova, e registra o aditivo assinado. */
export function AmendmentReviewPage() {
  const { id: caseId, amendmentId } = useParams()
  const amendment = useAmendment(amendmentId)
  const a = amendment.data
  if (amendment.isPending) return <p>Carregando…</p>
  if (amendment.error) return <p role="alert" className="error">Não foi possível carregar o termo aditivo.</p>
  if (!a) return <p>Termo aditivo não encontrado.</p>
  return (
    <ChangeReview
      caseId={caseId!}
      title={`Termo Aditivo nº ${a.sequence}`}
      subtitle={a.new_start_date && a.new_end_date ? `Nova vigência de ${fmtDate(a.new_start_date)} a ${fmtDate(a.new_end_date)}` : null}
      record={a}
      invalidate={[['tce-amendment', a.id], ['tce-amendments', caseId]]}
      actions={{
        approve: () => reviewAmendment(a.id, 'approve'),
        requestChanges: (r) => reviewAmendment(a.id, 'request_changes', r),
        sign: (d) => registerAmendmentSigned(a.id, d),
        download: () => downloadAmendment(a.id),
      }}
      mirror={{ key: ['amendment-mirror', a.id, a.updated_at], fetch: () => fetchAmendmentData(a.id), build: buildAmendmentBlob }}
      signLabel="Termo aditivo assinado entregue — data da assinatura"
      signHint="A nova vigência passa a valer e o processo fica “Prorrogado”. O aditivo precisa ter sido assinado antes do término da vigência atual."
    />
  )
}

/** T043: o coordenador analisa a rescisão, aprova, e registra a rescisão assinada (encerra o processo). */
export function TerminationReviewPage() {
  const { id: caseId } = useParams()
  const termination = useTermination(caseId)
  const t = termination.data
  if (termination.isPending) return <p>Carregando…</p>
  if (termination.error) return <p role="alert" className="error">Não foi possível carregar a rescisão.</p>
  if (!t) return <p>Este processo não tem rescisão.</p>
  const reason = TERMINATION_REASONS.find((r) => r.value === t.reason)?.label
  return (
    <ChangeReview
      caseId={caseId!}
      title="Rescisão do TCE"
      subtitle={t.termination_date ? `A partir de ${fmtDate(t.termination_date)}${reason ? ` · ${reason}` : ''}` : null}
      record={t}
      invalidate={[['tce-termination', caseId]]}
      actions={{
        approve: () => reviewTermination(caseId!, 'approve'),
        requestChanges: (r) => reviewTermination(caseId!, 'request_changes', r),
        sign: (d) => registerTerminationSigned(caseId!, d),
        download: () => downloadTermination(caseId!),
      }}
      mirror={{ key: ['termination-mirror', t.id, t.updated_at], fetch: () => fetchTerminationData(caseId!), build: buildTerminationBlob }}
      signLabel="Rescisão assinada entregue — data da assinatura"
      signHint="O processo passa a “Rescindido” e é encerrado sem relatório final; nenhum documento dele poderá mais ser alterado."
    />
  )
}

function ChangeReview<D extends ChangeContext>(props: {
  caseId: string
  title: string
  subtitle: string | null
  record: Reviewable
  invalidate: unknown[][]
  actions: Actions
  mirror: { key: unknown[]; fetch: () => Promise<D>; build: (d: D) => Promise<Blob> }
  signLabel: string
  signHint: string
}) {
  const { caseId, record: r, actions } = props
  const kase = useCase(caseId)
  const caseClosed = ['completed', 'terminated_early'].includes(kase.data?.status ?? '')
  // Nome/RA para o cabeçalho: os mesmos dados do espelho.
  const header = useQuery({ queryKey: props.mirror.key, queryFn: props.mirror.fetch })
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [signedOn, setSignedOn] = useState(todayIso())

  const refresh = () => {
    for (const key of props.invalidate) queryClient.invalidateQueries({ queryKey: key })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
    queryClient.invalidateQueries({ queryKey: ['review-events', caseId] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-queue'] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-processes'] })
  }
  const approve = useMutation({ mutationFn: actions.approve, onSuccess: refresh })
  const requestChanges = useMutation({
    mutationFn: () => actions.requestChanges(reason),
    onSuccess: () => {
      setReason('')
      refresh()
    },
  })
  const sign = useMutation({ mutationFn: () => actions.sign(signedOn), onSuccess: refresh })
  const download = useMutation({ mutationFn: actions.download, onSettled: refresh })

  const student = header.data?.student
  const busy = approve.isPending || requestChanges.isPending || sign.isPending
  const actionError = approve.error ?? requestChanges.error ?? sign.error

  return (
    <>
      <p>
        <Link to={`/coordenador/processos/${caseId}`}>← Processo</Link> · <Link to={`/coordenador/processos/${caseId}/tce`}>TCE deste processo</Link>
      </p>
      <h1>
        {props.title}
        {student ? ` — ${student.full_name}` : ''}
      </h1>
      <p className="muted">
        {student && <>RA {student.ra} · </>}
        {props.subtitle}
      </p>
      <CaseStudentContact caseId={caseId} />

      <div className="tce-layout">
        <section>
          <h2>Espelho</h2>
          {r.status === 'draft' || r.status === 'changes_requested' ? (
            <p className="muted">
              Está com o aluno ({CHANGE_STATUS_LABEL[r.status].toLowerCase()}). O espelho mostra os dados atuais, ainda não
              enviados.
            </p>
          ) : (
            <p className="muted small">Documento como será impresso (data de hoje no local da assinatura).</p>
          )}
          <DocxMirror queryKey={props.mirror.key} fetchData={props.mirror.fetch} buildBlob={props.mirror.build} label={`Espelho — ${props.title}`} />
        </section>

        <aside className="card checklist" aria-live="polite">
          <h2>Situação</h2>
          <p>
            <strong>{CHANGE_STATUS_LABEL[r.status]}</strong>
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
              {approve.isPending ? 'Aprovando…' : 'Aprovar — liberar a impressão'}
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
                {r.status === 'approved' ? 'Reabrir pedindo correção — motivo' : 'Pedir correção — motivo'}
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
                {props.signLabel}
                <input type="date" value={signedOn} max={todayIso()} onChange={(e) => setSignedOn(e.target.value)} />
              </label>
              <button type="submit" disabled={busy || !signedOn}>
                {sign.isPending ? 'Registrando…' : 'Registrar como assinado'}
              </button>
              <p className="muted small">{props.signHint}</p>
            </form>
          )}
          {actionError && (
            <p role="alert" className="error">
              {actionError.message}
            </p>
          )}
          {(r.status === 'approved' || r.status === 'signed') && (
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

      <CaseDocuments caseId={caseId} canUpload={caseAcceptsDocuments(kase.data?.status)} />
    </>
  )
}
