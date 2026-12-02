import { useState } from 'react'
import { CaseStudentContact } from '../coordinator/ContactLinks.tsx'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { useCase } from '../cases/casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments, type DocumentKind } from '../documents/documentsData.ts'
import { CancelEquivalence } from './CancelEquivalence.tsx'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import { FICHA_ITEMS, type EquivalenceDecision, type EquivalenceKind, type EquivalenceRequest } from './equivalenceDocument.ts'
import {
  BOND_LABEL,
  CANCEL_REASON_LABEL,
  DECISION_LABEL,
  EQUIVALENCE_STATUS_LABEL,
  EQ_UPLOAD_KINDS,
  buildFichaBlob,
  downloadDeclaration,
  downloadFicha,
  fetchEquivalenceData,
  registerEquivalenceReceived,
  registerEquivalenceSigned,
  reviewEquivalence,
  setEquivalenceDelivered,
  setEquivalenceVerification,
  useEquivalence,
  verificationItems,
} from './equivalenceData.ts'

const UPLOADS: DocumentKind[] = [...EQ_UPLOAD_KINDS, 'other']

/**
 * T053: o Coordenador de Estágio faz a pré-análise (aprova a prévia ou pede correção), registra o recebimento dos
 * documentos protocolados na Secretaria e, na análise final, dá o parecer (RN-EQ-01) ou a devolutiva; depois
 * registra a ficha assinada (spec §8, "Equivalência — duas análises").
 */
export function EquivalenceReviewPage() {
  const { id: caseId } = useParams()
  const request = useEquivalence(caseId)
  if (request.isPending) return <p>Carregando…</p>
  if (request.error) return <p role="alert" className="error">Não foi possível carregar o pedido.</p>
  if (!request.data) return <NoRequest caseId={caseId!} />
  // Remonta (e relê o formulário) só quando o pedido muda de etapa ou de decisão; marcar a
  // conferência ou imprimir a ficha mexem em updated_at e não podem apagar o que está sendo digitado.
  const r = request.data
  return <Review key={`${r.status}|${r.submitted_at ?? ''}|${r.decided_at ?? ''}`} caseId={caseId!} r={r} />
}

function NoRequest({ caseId }: { caseId: string }) {
  const kase = useCase(caseId)
  return (
    <>
      <p>
        <Link to={`/coordenador/processos/${caseId}`}>← Processo</Link>
      </p>
      {kase.data?.status === 'completed' ? (
        <p>Processo encerrado{kase.data.final_reason ? ` — ${kase.data.final_reason}` : ''}.</p>
      ) : (
        <>
          <p>O aluno ainda não começou o pedido de equivalência.</p>
          {kase.data?.status === 'open' && <CancelEquivalence caseId={caseId} />}
        </>
      )}
    </>
  )
}

/**
 * Lista de marcações gravada a cada clique: marca na hora, trava o item até o banco responder e, em erro, volta a
 * marcação e guarda a mensagem. Sem valor próprio (null), mostra `fallback`.
 */
function useInstantChecklist(
  initial: Record<string, boolean> | null,
  fallback: Record<string, boolean>,
  save: (key: string, checked: boolean) => Promise<Record<string, boolean>>,
  onSaved: (saved: Record<string, boolean>) => void,
) {
  const [own, setOwn] = useState(initial)
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const values = own ?? fallback
  const toggle = async (key: string, checked: boolean) => {
    setError(null)
    setOwn((cur) => ({ ...(cur ?? fallback), [key]: checked }))
    setSaving((cur) => new Set(cur).add(key))
    try {
      const saved = await save(key, checked)
      setOwn((cur) => ({ ...(cur ?? saved), [key]: !!saved[key] }))
      onSaved(saved)
    } catch (e) {
      setOwn((cur) => ({ ...(cur ?? fallback), [key]: !checked }))
      setError((e as Error).message || 'Não foi possível gravar a marcação.')
    } finally {
      setSaving((cur) => {
        const next = new Set(cur)
        next.delete(key)
        return next
      })
    }
  }
  return { values, saving, error, toggle }
}

const asRecord = (kinds: readonly string[]) => Object.fromEntries(kinds.map((k) => [k, true]))

function Review({ caseId, r }: { caseId: string; r: EquivalenceRequest }) {
  const kase = useCase(caseId)
  const caseClosed = kase.data?.status === 'completed'
  const data = useQuery({
    queryKey: ['equivalence-mirror', caseId, r.updated_at, (r.delivered_kinds ?? []).join()],
    queryFn: () => fetchEquivalenceData(caseId),
  })
  const queryClient = useQueryClient()
  const [decision, setDecision] = useState<EquivalenceDecision | ''>(r.decision ?? '')
  const [hours, setHours] = useState(r.remaining_hours ? String(r.remaining_hours) : '')
  const [reason, setReason] = useState(r.decision_reason ?? '')
  const [changes, setChanges] = useState('')
  const [returnNote, setReturnNote] = useState('')
  const [receivedOn, setReceivedOn] = useState(todayIso())
  const [signedOn, setSignedOn] = useState(todayIso())
  const patchRequest = (patch: Partial<EquivalenceRequest>) =>
    queryClient.setQueryData<EquivalenceRequest | null>(['equivalence', caseId], (old) => old && { ...old, ...patch })

  /** RN-DVE-02: conferência gravada a cada marcação. */
  const verification = useInstantChecklist(
    r.verification ?? {},
    {},
    (key, checked) => setEquivalenceVerification(caseId, key, checked),
    (saved) => patchRequest({ verification: saved }),
  )
  /** Itens da ficha entregues no papel (antes do recebimento, valem os anexos enviados). */
  const attachedKinds = data.data?.attached_kinds ?? []
  const delivered = useInstantChecklist(
    r.delivered_kinds ? asRecord(r.delivered_kinds) : null,
    asRecord(attachedKinds),
    async (kind, checked) => asRecord(await setEquivalenceDelivered(caseId, kind as EquivalenceKind, checked)),
    (saved) => patchRequest({ delivered_kinds: Object.keys(saved) as EquivalenceKind[] }),
  )

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['equivalence', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-queue'] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-processes'] })
  }
  const preApprove = useMutation({ mutationFn: () => reviewEquivalence(caseId, 'pre_approve'), onSuccess: refresh })
  const receive = useMutation({ mutationFn: () => registerEquivalenceReceived(caseId, receivedOn), onSuccess: refresh })
  const decide = useMutation({
    mutationFn: () =>
      reviewEquivalence(caseId, decision as EquivalenceDecision, {
        remainingHours: decision === 'partial_equivalence' ? Number(hours) : null,
        reason: decision === 'not_equivalent' ? reason : null,
        verification: verification.values,
      }),
    onSuccess: refresh,
  })
  const returnDocs = useMutation({ mutationFn: () => reviewEquivalence(caseId, 'return_documents', { reason: returnNote }), onSuccess: refresh })
  const requestChanges = useMutation({ mutationFn: () => reviewEquivalence(caseId, 'request_changes', { reason: changes }), onSuccess: refresh })
  const sign = useMutation({ mutationFn: () => registerEquivalenceSigned(caseId, signedOn), onSuccess: refresh })
  const ficha = useMutation({ mutationFn: () => downloadFicha(caseId), onSettled: refresh })
  const declaration = useMutation({ mutationFn: () => downloadDeclaration(caseId) })

  const student = data.data?.student
  const open = !caseClosed
  const inPreAnalysis = open && r.status === 'submitted'
  const awaitingPaper = open && (r.status === 'pre_approved' || r.status === 'returned')
  const inFinal = open && (r.status === 'received' || r.status === 'decided')
  const canRequestChanges = inPreAnalysis || awaitingPaper || inFinal
  const busy =
    preApprove.isPending ||
    receive.isPending ||
    decide.isPending ||
    returnDocs.isPending ||
    requestChanges.isPending ||
    sign.isPending ||
    verification.saving.size > 0 ||
    delivered.saving.size > 0
  const actionError = preApprove.error ?? receive.error ?? decide.error ?? returnDocs.error ?? requestChanges.error ?? sign.error
  const decisionValid =
    decision === 'full_equivalence' ||
    (decision === 'partial_equivalence' && Number(hours) > 0 && Number.isInteger(Number(hours))) ||
    (decision === 'not_equivalent' && reason.trim() !== '')
  const paperItems = r.delivered_kinds !== null

  return (
    <>
      <p>
        <Link to={`/coordenador/processos/${caseId}`}>← Processo</Link>
      </p>
      <h1>Equivalência {student ? `— ${student.full_name}` : ''}</h1>
      <p className="muted">
        {student && <>RA {student.ra} · </>}
        {r.bond_type ? BOND_LABEL[r.bond_type] : 'vínculo não informado'}
      </p>
      <CaseStudentContact caseId={caseId} />

      <div className="tce-layout">
        <section>
          <h2>Dados informados</h2>
          {(r.status === 'draft' || r.status === 'changes_requested') && (
            <p className="muted">O pedido está com o aluno ({EQUIVALENCE_STATUS_LABEL[r.status].toLowerCase()}).</p>
          )}
          <dl className="fields">
            <dt>Cargo ou função</dt>
            <dd>{r.job_title ?? '—'}</dd>
            <dt>Admissão</dt>
            <dd>{r.admission_date ? fmtDate(r.admission_date) : '—'}</dd>
            <dt>Período das atividades</dt>
            <dd>{r.period_start && r.period_end ? `${fmtDate(r.period_start)} a ${fmtDate(r.period_end)}` : '—'}</dd>
            <dt>Quem assina a declaração</dt>
            <dd>{r.declarant_name ?? '—'}</dd>
            <dt>Observações</dt>
            <dd>{r.student_notes ?? '—'}</dd>
          </dl>
          <h3>Atividades</h3>
          <ol className="small">
            {r.activities.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ol>
          <h3>Itens da ficha {paperItems ? '(entregues no papel)' : '(pelos anexos enviados)'}</h3>
          <ul className="small">
            {FICHA_ITEMS.map((i) => (
              <li key={i.kind}>
                {delivered.values[i.kind] ? '☒' : '☐'} {i.label}
              </li>
            ))}
          </ul>
          <button type="button" className="secondary" onClick={() => declaration.mutate()} disabled={declaration.isPending}>
            Baixar a declaração gerada (para comparar com a assinada)
          </button>
          {declaration.error && <p role="alert" className="error">{declaration.error.message}</p>}

          <h2>Espelho da ficha</h2>
          <DocxMirror
            queryKey={['equivalence-mirror', caseId, r.updated_at, (r.delivered_kinds ?? []).join()]}
            fetchData={() => fetchEquivalenceData(caseId)}
            buildBlob={buildFichaBlob}
            label="Espelho da ficha de equivalência"
          />
        </section>

        <aside className="card checklist" aria-live="polite">
          <h2>Situação</h2>
          <p>
            <strong>{EQUIVALENCE_STATUS_LABEL[r.status]}</strong>
          </p>
          {r.submitted_at && <p className="small">Enviado para pré-análise em {fmtDate(r.submitted_at)}</p>}
          {r.pre_approved_at && <p className="small">Prévia aprovada em {fmtDate(r.pre_approved_at)}</p>}
          {r.received_on && <p className="small">Documentos recebidos em {fmtDate(r.received_on)}</p>}
          {r.decision && (
            <p className="small">
              Parecer: <strong>{DECISION_LABEL[r.decision]}</strong>
              {r.decision === 'partial_equivalence' && ` — ${r.remaining_hours} horas a cumprir`}
              {r.decided_at && ` (${fmtDate(r.decided_at)})`}
            </p>
          )}
          {r.signed_on && <p className="small">Ficha assinada em {fmtDate(r.signed_on)}</p>}
          {(r.status === 'changes_requested' || r.status === 'returned') && r.review_note && (
            <p className="small">
              {r.status === 'returned' ? 'Devolutiva' : 'Correção pedida'}: <em>{r.review_note}</em>
            </p>
          )}
          {r.status === 'cancelled' && r.cancel_reason && (
            <p className="small">
              Motivo: <strong>{CANCEL_REASON_LABEL[r.cancel_reason]}</strong>
              {r.cancel_note && <> — {r.cancel_note}</>}
            </p>
          )}
          {caseClosed && <p className="muted small">Processo encerrado: a decisão não muda mais.</p>}

          {inPreAnalysis && (
            <div className="form">
              <p className="small">
                <strong>Pré-análise</strong>: confira os dados, as atividades e as cópias simples. Aprovar a prévia não é o
                parecer — o aluno imprime, colhe as assinaturas e protocola na Secretaria.
              </p>
              <button type="button" className="primary" onClick={() => preApprove.mutate()} disabled={busy}>
                {preApprove.isPending ? 'Registrando…' : 'Aprovar a prévia'}
              </button>
            </div>
          )}

          {awaitingPaper && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                receive.mutate()
              }}
            >
              <p className="small">
                {r.status === 'returned'
                  ? 'Aguardando o aluno corrigir e protocolar os documentos de novo na Secretaria.'
                  : 'Aguardando o aluno protocolar os documentos assinados na Secretaria.'}
              </p>
              <label>
                Peguei os documentos na Secretaria — data
                <input type="date" value={receivedOn} max={todayIso()} onChange={(e) => setReceivedOn(e.target.value)} />
              </label>
              <button type="submit" className="primary" disabled={busy || !receivedOn}>
                {receive.isPending ? 'Registrando…' : 'Registrar o recebimento'}
              </button>
            </form>
          )}

          {inFinal && (
            <>
              <fieldset>
                <legend>Itens entregues no papel (marcam a ficha)</legend>
                <p className="muted small">Cada item é gravado ao marcar.</p>
                {FICHA_ITEMS.map((i) => (
                  <label key={i.kind} className="choice small">
                    <input
                      type="checkbox"
                      checked={!!delivered.values[i.kind]}
                      disabled={delivered.saving.has(i.kind)}
                      onChange={(e) => void delivered.toggle(i.kind, e.target.checked)}
                    />
                    {i.label}
                  </label>
                ))}
                {delivered.error && (
                  <p role="alert" className="error small">
                    {delivered.error}
                  </p>
                )}
              </fieldset>
              <form
                className="form"
                onSubmit={(e) => {
                  e.preventDefault()
                  decide.mutate()
                }}
              >
                <fieldset>
                  <legend>Conferência (RN-DVE-02)</legend>
                  <p className="muted small">Cada item é gravado ao marcar.</p>
                  {verificationItems(r.bond_type).map((v) => (
                    <label key={v.key} className="choice small">
                      <input
                        type="checkbox"
                        checked={!!verification.values[v.key]}
                        disabled={verification.saving.has(v.key)}
                        onChange={(e) => void verification.toggle(v.key, e.target.checked)}
                      />
                      {v.label}
                    </label>
                  ))}
                  {verification.error && (
                    <p role="alert" className="error small">
                      {verification.error}
                    </p>
                  )}
                </fieldset>
                <fieldset>
                  <legend>Parecer</legend>
                  {(Object.keys(DECISION_LABEL) as EquivalenceDecision[]).map((d) => (
                    <label key={d} className="choice">
                      <input type="radio" name="decision" checked={decision === d} onChange={() => setDecision(d)} />
                      {DECISION_LABEL[d]}
                    </label>
                  ))}
                  {decision === 'partial_equivalence' && (
                    <label>
                      Horas que o aluno ainda precisa cumprir
                      <input inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ''))} />
                    </label>
                  )}
                  {decision === 'not_equivalent' && (
                    <label>
                      Motivo
                      <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
                    </label>
                  )}
                </fieldset>
                <button type="submit" className="primary" disabled={busy || !decisionValid}>
                  {decide.isPending ? 'Registrando…' : r.status === 'decided' ? 'Alterar o parecer' : 'Registrar o parecer'}
                </button>
              </form>
              <form
                className="form"
                onSubmit={(e) => {
                  e.preventDefault()
                  returnDocs.mutate()
                }}
              >
                <label>
                  Devolutiva — o que corrigir nos documentos (o aluno protocola de novo)
                  <textarea rows={3} value={returnNote} onChange={(e) => setReturnNote(e.target.value)} />
                </label>
                <button type="submit" className="secondary" disabled={busy || returnNote.trim() === ''}>
                  {returnDocs.isPending ? 'Enviando…' : 'Devolver os documentos para correção'}
                </button>
              </form>
            </>
          )}

          {canRequestChanges && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                requestChanges.mutate()
              }}
            >
              <label>
                Pedir correção dos dados ao aluno — motivo
                <textarea rows={3} value={changes} onChange={(e) => setChanges(e.target.value)} />
              </label>
              {!inPreAnalysis && (
                <p className="muted small">Volta o pedido para edição: depois do reenvio, há nova pré-análise e nova entrega.</p>
              )}
              <button type="submit" className="secondary" disabled={busy || changes.trim() === ''}>
                {requestChanges.isPending ? 'Enviando…' : 'Pedir correção dos dados'}
              </button>
            </form>
          )}

          {open && r.status === 'decided' && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                sign.mutate()
              }}
            >
              <label>
                Ficha assinada pelo coordenador de curso entregue — data
                <input type="date" value={signedOn} max={todayIso()} onChange={(e) => setSignedOn(e.target.value)} />
              </label>
              <button type="submit" disabled={busy || !signedOn}>
                {sign.isPending ? 'Registrando…' : 'Registrar a ficha assinada e encerrar'}
              </button>
            </form>
          )}
          {actionError && (
            <p role="alert" className="error">
              {actionError.message}
            </p>
          )}
          {(r.status === 'decided' || r.status === 'signed') && (
            <>
              <button type="button" className="secondary" onClick={() => ficha.mutate()} disabled={ficha.isPending}>
                {ficha.isPending ? 'Gerando…' : 'Baixar a ficha (.docx)'}
              </button>
              {ficha.error && <p role="alert" className="error">{ficha.error.message}</p>}
            </>
          )}
        </aside>
      </div>

      {kase.data?.status === 'open' && <CancelEquivalence caseId={caseId} />}

      <CaseDocuments caseId={caseId} canUpload={caseAcceptsDocuments(kase.data?.status)} kinds={UPLOADS} />
    </>
  )
}
