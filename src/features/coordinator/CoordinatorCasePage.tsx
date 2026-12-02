import { useMemo, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { useStudentPhotoUrl } from '../../lib/studentPhotos.ts'
import { CASE_STATUS_LABEL, MODALITY_LABEL } from '../cases/annex.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import { DECISION_LABEL, EQUIVALENCE_STATUS_LABEL, EQ_UPLOAD_KINDS } from '../equivalence/equivalenceData.ts'
import type { EquivalenceDecision } from '../equivalence/equivalenceDocument.ts'
import { PAE_STATUS_LABEL } from '../pae/paeData.ts'
import { REPORT_STATUS_LABEL } from '../reports/reportsData.ts'
import { TCE_STATUS_LABEL, fmtDate, todayIso, useReviewEvents } from '../tce/tceData.ts'
import { CHANGE_STATUS_LABEL } from '../tceChanges/changesData.ts'
import { describeHistory } from './caseHistory.ts'
import { displayName, useCourseStudents } from './coordinatorData.ts'
import { ContactLinks } from './ContactLinks.tsx'
import { endDateOf, processDeadlines, processStage, useCourseProcess, type CaseProcess } from './processesData.ts'

type Row = { name: string; status: string; detail?: string | null; path: string | null }

/** Documentos do processo, na ordem do fluxo, com o caminho da tela de análise. */
function documentRows(p: CaseProcess): Row[] {
  if (p.modality === 'equivalence') {
    const eq = p.equivalence
    return [
      {
        name: 'Pedido de equivalência',
        status: eq ? EQUIVALENCE_STATUS_LABEL[eq.status] : 'Não iniciado',
        detail: eq?.decision
          ? `${DECISION_LABEL[eq.decision as EquivalenceDecision]}${eq.decision === 'partial_equivalence' && eq.remaining_hours ? ` — ${eq.remaining_hours} horas a cumprir` : ''}`
          : null,
        path: eq ? 'equivalencia' : null,
      },
    ]
  }
  const rows: Row[] = []
  const end = endDateOf(p)
  rows.push({
    name: 'Termo de Compromisso (TCE)',
    status: p.tce ? TCE_STATUS_LABEL[p.tce.status] : 'Não iniciado',
    detail: p.tce?.start_date && end ? `Vigência ${fmtDate(p.tce.start_date)} a ${fmtDate(end)}` : null,
    path: p.tce ? 'tce' : null,
  })
  rows.push({ name: 'Plano de Atividades (PAE)', status: p.pae ? PAE_STATUS_LABEL[p.pae.status] : 'Não iniciado', path: p.pae ? 'pae' : null })
  for (const a of p.amendments) {
    rows.push({
      name: `Termo aditivo nº ${a.sequence}`,
      status: CHANGE_STATUS_LABEL[a.status],
      detail: a.new_end_date ? `Nova vigência até ${fmtDate(a.new_end_date)}` : null,
      path: `aditivos/${a.id}`,
    })
  }
  if (p.termination) {
    rows.push({
      name: 'Rescisão',
      status: CHANGE_STATUS_LABEL[p.termination.status],
      detail: p.termination.termination_date ? `A partir de ${fmtDate(p.termination.termination_date)}` : null,
      path: 'rescisao',
    })
  }
  p.partials.forEach((r, i) => {
    rows.push({
      name: `Relatório parcial nº ${i + 1}`,
      status: REPORT_STATUS_LABEL[r.status as keyof typeof REPORT_STATUS_LABEL] ?? r.status,
      detail: r.period_start && r.period_end ? `${fmtDate(r.period_start)} a ${fmtDate(r.period_end)}` : null,
      path: `relatorios/${r.id}`,
    })
  })
  if (p.final) {
    rows.push({
      name: 'Relatório final',
      status: REPORT_STATUS_LABEL[p.final.status as keyof typeof REPORT_STATUS_LABEL] ?? p.final.status,
      detail: p.final.period_end ? `Até ${fmtDate(p.final.period_end)}` : null,
      path: 'relatorio-final',
    })
    rows.push({
      name: 'Avaliação da empresa',
      status: p.evaluation ? (p.evaluation.company_result === 'approved' ? 'Aprovado pela empresa' : 'Reprovado pela empresa') : 'Não registrada',
      path: 'relatorio-final',
    })
  }
  return rows
}

/** T061 (e T060): visão do processo inteiro para o coordenador — documentos, histórico e anexos. */
export function CoordinatorCasePage() {
  const { id } = useParams()
  const { profile } = useAuth()
  const process = useCourseProcess(id)
  const events = useReviewEvents(id)
  const students = useCourseStudents(true)
  const ra = process.data?.student?.ra ?? null
  const photo = useStudentPhotoUrl(ra)
  const rosterStudent = useMemo(() => students.data?.find((s) => s.ra === ra) ?? null, [students.data, ra])

  if (process.isPending) return <p>Carregando…</p>
  if (process.error) return <p role="alert" className="error">Não foi possível carregar o processo.</p>
  if (!process.data) return <p>Processo não encontrado.</p>

  const p = process.data
  const name = (rosterStudent && displayName(rosterStudent)) || p.student?.full_name || 'Aluno'
  const stage = processStage(p)
  const deadlines = processDeadlines(p, todayIso())
  const history = describeHistory(events.data ?? [], p, profile?.id)
  const closed = p.status === 'completed' || p.status === 'terminated_early'

  return (
    <>
      <p>
        <Link to="/coordenador/processos">← Processos</Link>
      </p>
      <div className="case-header">
        {photo.data ? (
          <img className="avatar" src={photo.data} alt={`Foto de ${name}`} />
        ) : (
          <span className="avatar placeholder" aria-hidden="true" />
        )}
        <div>
          <h1>{name}</h1>
          <p className="muted">
            RA {ra ?? '—'}
            {rosterStudent?.semester && <> · {rosterStudent.semester}º sem. no cadastro</>} · {MODALITY_LABEL[p.modality]} · aberto em{' '}
            {fmtDate(p.created_at)}
          </p>
          {rosterStudent && (
            <p className="small contact-links">
              <ContactLinks student={rosterStudent} />
            </p>
          )}
        </div>
      </div>

      <section className="card">
        <h2>Situação</h2>
        <dl className="fields">
          <dt>Processo</dt>
          <dd>
            <strong>{CASE_STATUS_LABEL[p.status]}</strong>
            {p.status === 'completed' && p.modality === 'conventional' && (
              <> — parecer final {p.final_result === 'rejected' ? 'reprovado' : 'aprovado'}</>
            )}
            {p.final_reason && <> · “{p.final_reason}”</>}
          </dd>
          <dt>Próxima etapa</dt>
          <dd>
            {stage.path && !closed ? <Link to={stage.path}>{stage.label}</Link> : stage.label}
            {stage.who !== 'none' && <span className="muted small"> · {stage.who === 'coordinator' ? 'com você' : 'com o aluno'}</span>}
          </dd>
          {p.modality === 'conventional' && (
            <>
              <dt>Início válido (RN-PAE-01)</dt>
              <dd>{p.valid_start_date ? fmtDate(p.valid_start_date) : 'ainda não definido (TCE e PAE assinados)'}</dd>
              {deadlines.end && (
                <>
                  <dt>Término da vigência</dt>
                  <dd>
                    {fmtDate(deadlines.end)}
                    {p.current_end_date && ' (prorrogada por aditivo)'}
                    {deadlines.daysToEnd !== null && (
                      <span className={deadlines.daysToEnd < 0 || deadlines.amendmentDue ? 'warn' : 'muted'}>
                        {' '}
                        ·{' '}
                        {deadlines.daysToEnd < 0 ? `terminou há ${-deadlines.daysToEnd} dia(s)` : `faltam ${deadlines.daysToEnd} dia(s)`}
                        {deadlines.amendmentDue && ', sem termo aditivo em andamento'}
                      </span>
                    )}
                  </dd>
                </>
              )}
              {deadlines.partialDue && (
                <>
                  <dt>Relatório parcial</dt>
                  <dd className="warn">
                    {deadlines.partialDue.overdue ? 'atrasado desde' : 'a entregar até'} {fmtDate(deadlines.partialDue.due)}
                  </dd>
                </>
              )}
            </>
          )}
        </dl>
      </section>

      <section className="card">
        <h2>Documentos</h2>
        <table className="doc-table">
          <thead>
            <tr>
              <th>Documento</th>
              <th>Situação</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {documentRows(p).map((r) => (
              <tr key={r.name}>
                <td>
                  {r.name}
                  {r.detail && <div className="muted small">{r.detail}</div>}
                </td>
                <td>{r.status}</td>
                <td>{r.path ? <Link to={r.path}>Abrir</Link> : <span className="muted small">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Histórico</h2>
        {events.isPending && <p>Carregando…</p>}
        {events.error && <p role="alert" className="error">Não foi possível carregar o histórico.</p>}
        {events.data && history.length === 0 && <p className="muted small">Nenhuma movimentação ainda.</p>}
        {history.length > 0 && (
          <ol className="history">
            {history.map((e) => (
              <HistoryItem key={e.id} at={e.at} who={e.who} subject={e.subject} change={e.change}>
                {e.reason}
              </HistoryItem>
            ))}
          </ol>
        )}
      </section>

      <CaseDocuments
        caseId={p.id}
        canUpload={caseAcceptsDocuments(p.status)}
        kinds={p.modality === 'equivalence' ? [...EQ_UPLOAD_KINDS, 'other'] : undefined}
      />
    </>
  )
}

function HistoryItem(props: { at: string; who: string; subject: string; change: string; children: ReactNode }) {
  return (
    <li>
      <span className="muted small">
        {new Date(props.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {props.who}
      </span>
      <div>
        <strong>{props.subject}</strong>: {props.change}
      </div>
      {props.children && <div className="small">“{props.children}”</div>}
    </li>
  )
}
