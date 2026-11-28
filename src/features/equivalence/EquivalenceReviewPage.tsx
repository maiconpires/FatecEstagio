import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { useCase } from '../cases/casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments, type DocumentKind } from '../documents/documentsData.ts'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import { FICHA_ITEMS, type EquivalenceDecision, type EquivalenceRequest } from './equivalenceDocument.ts'
import {
  BOND_LABEL,
  DECISION_LABEL,
  EQUIVALENCE_STATUS_LABEL,
  EQ_UPLOAD_KINDS,
  buildFichaBlob,
  downloadDeclaration,
  downloadFicha,
  fetchEquivalenceData,
  registerEquivalenceSigned,
  reviewEquivalence,
  useEquivalence,
  verificationItems,
} from './equivalenceData.ts'

const UPLOADS: DocumentKind[] = [...EQ_UPLOAD_KINDS, 'other']

/** T053: o Coordenador de Estágio analisa e decide a equivalência (RN-EQ-01) e registra a ficha assinada. */
export function EquivalenceReviewPage() {
  const { id: caseId } = useParams()
  const request = useEquivalence(caseId)
  if (request.isPending) return <p>Carregando…</p>
  if (request.error) return <p role="alert" className="error">Não foi possível carregar o pedido.</p>
  if (!request.data) return <p>O aluno ainda não começou o pedido de equivalência.</p>
  return <Review key={request.data.updated_at} caseId={caseId!} r={request.data} />
}

function Review({ caseId, r }: { caseId: string; r: EquivalenceRequest }) {
  const kase = useCase(caseId)
  const caseClosed = kase.data?.status === 'completed'
  const data = useQuery({ queryKey: ['equivalence-mirror', caseId, r.updated_at], queryFn: () => fetchEquivalenceData(caseId) })
  const queryClient = useQueryClient()
  const [decision, setDecision] = useState<EquivalenceDecision | ''>(r.decision ?? '')
  const [hours, setHours] = useState(r.remaining_hours ? String(r.remaining_hours) : '')
  const [reason, setReason] = useState(r.decision_reason ?? '')
  const [verification, setVerification] = useState<Record<string, boolean>>(r.verification ?? {})
  const [changes, setChanges] = useState('')
  const [signedOn, setSignedOn] = useState(todayIso())

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['equivalence', caseId] })
    queryClient.invalidateQueries({ queryKey: ['case', caseId] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-queue'] })
    queryClient.invalidateQueries({ queryKey: ['coordinator-processes'] })
  }
  const decide = useMutation({
    mutationFn: () =>
      reviewEquivalence(caseId, decision as EquivalenceDecision, {
        remainingHours: decision === 'partial_equivalence' ? Number(hours) : null,
        reason: decision === 'not_equivalent' ? reason : null,
        verification,
      }),
    onSuccess: refresh,
  })
  const requestChanges = useMutation({ mutationFn: () => reviewEquivalence(caseId, 'request_changes', { reason: changes }), onSuccess: refresh })
  const sign = useMutation({ mutationFn: () => registerEquivalenceSigned(caseId, signedOn), onSuccess: refresh })
  const ficha = useMutation({ mutationFn: () => downloadFicha(caseId), onSettled: refresh })
  const declaration = useMutation({ mutationFn: () => downloadDeclaration(caseId) })

  const student = data.data?.student
  const attached = new Set(data.data?.attached_kinds ?? [])
  const canDecide = !caseClosed && (r.status === 'submitted' || r.status === 'decided')
  const busy = decide.isPending || requestChanges.isPending || sign.isPending
  const actionError = decide.error ?? requestChanges.error ?? sign.error
  const decisionValid =
    decision === 'full_equivalence' ||
    (decision === 'partial_equivalence' && Number(hours) > 0 && Number.isInteger(Number(hours))) ||
    (decision === 'not_equivalent' && reason.trim() !== '')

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
          <h3>Itens da ficha (pelos anexos)</h3>
          <ul className="small">
            {FICHA_ITEMS.map((i) => (
              <li key={i.kind}>
                {attached.has(i.kind) ? '☒' : '☐'} {i.label}
              </li>
            ))}
          </ul>
          <button type="button" className="secondary" onClick={() => declaration.mutate()} disabled={declaration.isPending}>
            Baixar a declaração gerada (para comparar com a assinada)
          </button>
          {declaration.error && <p role="alert" className="error">{declaration.error.message}</p>}

          <h2>Espelho da ficha</h2>
          <DocxMirror
            queryKey={['equivalence-mirror', caseId, r.updated_at]}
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
          {r.submitted_at && <p className="small">Enviado em {fmtDate(r.submitted_at)}</p>}
          {r.decision && (
            <p className="small">
              Decisão: <strong>{DECISION_LABEL[r.decision]}</strong>
              {r.decision === 'partial_equivalence' && ` — ${r.remaining_hours} horas a cumprir`}
              {r.decided_at && ` (${fmtDate(r.decided_at)})`}
            </p>
          )}
          {r.signed_on && <p className="small">Ficha assinada em {fmtDate(r.signed_on)}</p>}
          {r.status === 'changes_requested' && r.review_note && (
            <p className="small">
              Correção pedida: <em>{r.review_note}</em>
            </p>
          )}
          {caseClosed && <p className="muted small">Processo encerrado: a decisão não muda mais.</p>}

          {canDecide && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                decide.mutate()
              }}
            >
              <fieldset>
                <legend>Conferência (RN-DVE-02)</legend>
                {verificationItems(r.bond_type).map((v) => (
                  <label key={v.key} className="choice small">
                    <input
                      type="checkbox"
                      checked={!!verification[v.key]}
                      onChange={(e) => setVerification((cur) => ({ ...cur, [v.key]: e.target.checked }))}
                    />
                    {v.label}
                  </label>
                ))}
              </fieldset>
              <fieldset>
                <legend>Decisão</legend>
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
                {decide.isPending ? 'Registrando…' : r.status === 'decided' ? 'Alterar a decisão' : 'Registrar a decisão'}
              </button>
            </form>
          )}

          {canDecide && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                requestChanges.mutate()
              }}
            >
              <label>
                Pedir correção ao aluno — motivo
                <textarea rows={3} value={changes} onChange={(e) => setChanges(e.target.value)} />
              </label>
              <button type="submit" className="secondary" disabled={busy || changes.trim() === ''}>
                {requestChanges.isPending ? 'Enviando…' : 'Pedir correção'}
              </button>
            </form>
          )}

          {!caseClosed && r.status === 'decided' && (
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

      <CaseDocuments caseId={caseId} canUpload={caseAcceptsDocuments(kase.data?.status)} kinds={UPLOADS} />
    </>
  )
}
