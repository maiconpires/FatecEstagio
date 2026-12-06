import { useDeferredValue, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { useStudentPhotoUrls } from '../../lib/studentPhotos.ts'
import { CASE_STATUS_LABEL, type CaseStatus } from '../cases/annex.ts'
import { fmtDate, todayIso } from '../tce/tceData.ts'
import { displayName, normalizeSearch, useCourseStudents } from './coordinatorData.ts'
import {
  ENDING_SOON_DAYS,
  compareProcesses,
  matchesDeadline,
  matchesSituation,
  processDeadlines,
  processStage,
  useCourseProcesses,
  type DeadlineFilter,
  type Deadlines,
  type SituationFilter,
} from './processesData.ts'

const SITUATIONS: { value: SituationFilter; label: string }[] = [
  { value: 'in_progress', label: 'Em andamento' },
  { value: 'awaiting_me', label: 'Aguardando minha ação' },
  ...(['open', 'active', 'extended', 'terminated_early', 'completed'] as CaseStatus[]).map((s) => ({
    value: s,
    label: CASE_STATUS_LABEL[s],
  })),
  { value: 'all', label: 'Todos' },
]

const DEADLINES: { value: DeadlineFilter; label: string }[] = [
  { value: 'any', label: 'Qualquer prazo' },
  { value: 'ending_soon', label: `Vigência termina em até ${ENDING_SOON_DAYS} dias sem aditivo` },
  { value: 'ended', label: 'Vigência já terminou' },
  { value: 'partial_due', label: 'Relatório parcial a entregar' },
]

/** T019 (RF-05): processos do curso por situação e prazo, com foto para identificação. */
export function CoordinatorProcessesPage() {
  const { profile } = useAuth()
  // Curso(s) do coordenador (coordinator_courses), separados por " · " para exibição.
  const course = profile?.courses.length ? profile.courses.join(' · ') : null
  const processes = useCourseProcesses(!!course)
  // Nome social prevalece: vem do roster do curso (a fila só tem o nome do perfil).
  const students = useCourseStudents(!!course)
  const [situation, setSituation] = useState<SituationFilter>('in_progress')
  const [deadline, setDeadline] = useState<DeadlineFilter>('any')
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)

  const rows = useMemo(() => {
    const today = todayIso()
    const names = new Map((students.data ?? []).map((s) => [s.ra, displayName(s)]))
    return (processes.data ?? []).map((p) => {
      const ra = p.student?.ra ?? null
      return {
        p,
        ra,
        name: (ra && names.get(ra)) || p.student?.full_name || 'Aluno',
        stage: processStage(p),
        deadlines: processDeadlines(p, today),
      }
    })
  }, [processes.data, students.data])

  const visible = useMemo(() => {
    const terms = normalizeSearch(deferredQuery).split(/\s+/).filter(Boolean)
    return rows
      .filter((r) => matchesSituation(r.p, r.stage, situation) && matchesDeadline(r.deadlines, deadline))
      .filter((r) => {
        const hay = normalizeSearch(`${r.name} ${r.p.student?.full_name ?? ''} ${r.ra ?? ''}`)
        return terms.every((t) => hay.includes(t))
      })
      .sort(compareProcesses)
  }, [rows, situation, deadline, deferredQuery])

  const ras = useMemo(() => [...new Set(visible.map((r) => r.ra).filter((ra): ra is string => !!ra))], [visible])
  const photos = useStudentPhotoUrls(ras)
  const awaiting = rows.filter((r) => r.stage.who === 'coordinator').length

  if (!course) {
    return (
      <>
        <h1>Processos de estágio</h1>
        <p role="alert" className="error">
          Seu perfil de coordenador não tem curso definido. Peça ao administrador para atribuir seu(s) curso(s).
        </p>
      </>
    )
  }

  return (
    <>
      <h1>Processos de estágio</h1>
      <p className="muted">
        {course} · estágio convencional e por equivalência
        {processes.data && (
          <>
            {' '}
            · {rows.length} processo(s), {awaiting} aguardando sua ação
          </>
        )}
      </p>

      <div className="filters">
        <label>
          Situação
          <select value={situation} onChange={(e) => setSituation(e.target.value as SituationFilter)}>
            {SITUATIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Prazo
          <select value={deadline} onChange={(e) => setDeadline(e.target.value as DeadlineFilter)}>
            {DEADLINES.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="search grow">
          Aluno
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Nome ou RA"
            autoComplete="off"
          />
        </label>
      </div>

      {processes.isPending && <p>Carregando…</p>}
      {processes.error && <p role="alert" className="error">Não foi possível carregar os processos.</p>}
      {processes.data && processes.data.length === 0 && <p className="muted">Nenhum processo aberto no curso.</p>}
      {processes.data && processes.data.length > 0 && visible.length === 0 && (
        <p className="muted">Nenhum processo com esses filtros.</p>
      )}

      {visible.length > 0 && (
        <ul className="process-list">
          {visible.map(({ p, ra, name, stage, deadlines }) => {
            const photo = ra ? photos.data?.get(ra) : undefined
            return (
              <li key={p.id} className={stage.who === 'coordinator' ? 'mine' : undefined}>
                {photo ? (
                  <img className="avatar" src={photo} alt={`Foto de ${name}`} loading="lazy" />
                ) : (
                  <span className="avatar placeholder" aria-hidden="true" />
                )}
                <div className="who">
                  <Link to={`/coordenador/processos/${p.id}`}>
                    <strong>{name}</strong>
                  </Link>
                  <span className="muted small">
                    {ra && <>RA {ra} · </>}
                    {CASE_STATUS_LABEL[p.status]}
                  </span>
                </div>
                <div className="stage">
                  {stage.path ? (
                    <Link to={`/coordenador/processos/${p.id}/${stage.path}`}>{stage.label}</Link>
                  ) : (
                    <span>{stage.label}</span>
                  )}
                  <span className="muted small">
                    {stage.who === 'coordinator' ? 'Com você' : stage.who === 'student' ? 'Com o aluno' : ''}
                  </span>
                </div>
                {p.modality === 'equivalence' ? (
                  <div className="deadline muted small">Equivalência (sem vigência)</div>
                ) : (
                  <DeadlineCell start={p.tce?.start_date ?? null} d={deadlines} />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function DeadlineCell({ start, d }: { start: string | null; d: Deadlines }) {
  if (!d.end) return <div className="deadline muted small">Vigência ainda não informada</div>
  const left = d.daysToEnd
  return (
    <div className="deadline small">
      <span>
        {start ? fmtDate(start) : '…'} a {fmtDate(d.end)}
      </span>
      {left !== null && (
        <span className={left < 0 || left <= ENDING_SOON_DAYS ? 'warn' : 'muted'}>
          {left < 0
            ? `terminou há ${-left} dia(s)`
            : left === 0
              ? 'termina hoje'
              : `faltam ${left} dia(s)`}
        </span>
      )}
      {d.amendmentDue && <span className="warn">Sem termo aditivo em andamento</span>}
      {d.partialDue && (
        <span className="warn">
          Relatório parcial {d.partialDue.overdue ? 'atrasado desde' : 'até'} {fmtDate(d.partialDue.due)}
        </span>
      )}
    </div>
  )
}
