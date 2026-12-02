import { useDeferredValue, useMemo, useState } from 'react'
import { useAuth } from '../../app/auth/authContext.ts'
import { useStudentPhotoUrls } from '../../lib/studentPhotos.ts'
import { Link } from 'react-router'
import {
  displayName,
  filterStudents,
  outlookComposeUrl,
  whatsappUrl,
  useCoordinatorQueue,
  useCourseStudents,
  type CourseStudent,
  queuePath,
  type QueueItem,
} from './coordinatorData.ts'
import { fmtDate } from '../tce/tceData.ts'

/** T019a: alunos do curso do coordenador, com foto, para identificação em atendimento remoto. */
export function CoordinatorStudentsPage() {
  const { profile } = useAuth()
  const course = profile?.course ?? null
  const students = useCourseStudents(!!course)
  const ras = useMemo(() => (students.data ?? []).map((s) => s.ra), [students.data])
  const photos = useStudentPhotoUrls(ras)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const visible = useMemo(() => filterStudents(students.data ?? [], deferredQuery), [students.data, deferredQuery])
  // O perfil do aluno não guarda o nome: ele vem do cadastro importado (nome social prevalece).
  const names = useMemo(() => new Map((students.data ?? []).map((s) => [s.ra, displayName(s)])), [students.data])

  if (!course) {
    return (
      <>
        <h1>Alunos do curso</h1>
        <p role="alert" className="error">
          Seu perfil de coordenador não tem curso definido. Peça ao administrador para preenchê-lo.
        </p>
      </>
    )
  }

  return (
    <>
      <DocumentQueue names={names} />
      <h1>Alunos do curso</h1>
      <p className="muted">
        {course}
        {students.data && <> · {students.data.length} aluno(s)</>}
      </p>

      <label className="search">
        <span className="visually-hidden">Buscar aluno</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nome, RA ou e-mail"
          autoComplete="off"
        />
      </label>

      {students.isPending && <p>Carregando…</p>}
      {students.error && <p role="alert" className="error">Não foi possível carregar os alunos.</p>}
      {students.data && students.data.length === 0 && (
        <p className="muted">Nenhum aluno deste curso foi importado ainda.</p>
      )}
      {students.data && students.data.length > 0 && visible.length === 0 && (
        <p className="muted">Nenhum aluno encontrado para “{deferredQuery}”.</p>
      )}

      <ul className="student-grid">
        {visible.map((s) => (
          <StudentCard key={s.ra} student={s} photoUrl={photos.data?.get(s.ra) ?? null} />
        ))}
      </ul>
    </>
  )
}

function StudentCard({ student: s, photoUrl }: { student: CourseStudent; photoUrl: string | null }) {
  const [enlarged, setEnlarged] = useState(false)
  const name = displayName(s)
  const emails = unique([s.email_institutional, s.email1, s.email2])
  const phones = unique([s.phone1, s.phone2])

  return (
    <li className={`student-card${enlarged ? ' enlarged' : ''}`}>
      {photoUrl ? (
        <button
          type="button"
          className="avatar"
          onClick={() => setEnlarged((v) => !v)}
          title={enlarged ? 'Reduzir foto' : 'Ampliar foto'}
          aria-pressed={enlarged}
        >
          <img src={photoUrl} alt={`Foto de ${name}`} loading="lazy" />
        </button>
      ) : (
        <span className="avatar placeholder" aria-label="Sem foto">
          {initials(name)}
        </span>
      )}
      <div className="info">
        <strong>{name}</strong>
        {s.social_name && <span className="muted small">Nome civil: {s.full_name}</span>}
        <span className="small">
          RA {s.ra}
          {s.semester && <> · {s.semester}º sem.</>}
          {s.linked ? <span className="badge">acesso ativo</span> : <span className="badge off">sem acesso</span>}
        </span>
        {emails.map((e) => (
          <a
            key={e}
            className="small"
            href={outlookComposeUrl(e)}
            target="_blank"
            rel="noopener noreferrer"
            title="Escrever no Outlook (Office 365)"
          >
            {e}
          </a>
        ))}
        {phones.length > 0 && (
          <span className="small">
            {phones.map((p, i) => {
              const url = whatsappUrl(p)
              return (
                <span key={p}>
                  {i > 0 && ' · '}
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" title="Conversar no WhatsApp Web">
                      {p}
                    </a>
                  ) : (
                    p
                  )}
                </span>
              )
            })}
          </span>
        )}
      </div>
    </li>
  )
}

/** Sem vazios e sem repetição (o SIGA às vezes tem o mesmo telefone duas vezes). */
function unique(values: (string | null)[]) {
  return [...new Set(values.filter((v): v is string => !!v))]
}

function initials(name: string) {
  const parts = name.split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

const QUEUE: { kind: QueueItem['kind']; status: QueueItem['status']; title: string; empty?: string }[] = [
  { kind: 'tce', status: 'submitted', title: 'TCEs aguardando sua análise', empty: 'Nenhum TCE aguardando análise.' },
  { kind: 'pae', status: 'submitted', title: 'PAEs aguardando sua análise', empty: 'Nenhum PAE aguardando análise.' },
  { kind: 'report', status: 'submitted', title: 'Relatórios parciais aguardando sua análise' },
  { kind: 'final', status: 'submitted', title: 'Relatórios finais aguardando sua análise' },
  { kind: 'amendment', status: 'submitted', title: 'Termos aditivos aguardando sua análise' },
  { kind: 'termination', status: 'submitted', title: 'Rescisões aguardando sua análise' },
  { kind: 'equivalence', status: 'submitted', title: 'Pedidos de equivalência aguardando sua pré-análise' },
  { kind: 'equivalence', status: 'received', title: 'Equivalências com os documentos recebidos — aguardando seu parecer' },
  { kind: 'tce', status: 'approved', title: 'TCEs aprovados — aguardando a entrega do TCE assinado' },
  { kind: 'pae', status: 'approved', title: 'PAEs aprovados — aguardando a entrega do PAE assinado' },
  { kind: 'report', status: 'approved', title: 'Relatórios parciais aprovados — aguardando a entrega do relatório assinado' },
  { kind: 'final', status: 'approved', title: 'Relatórios finais aprovados — aguardando a entrega do relatório assinado' },
  { kind: 'final', status: 'signed', title: 'Relatórios finais assinados — aguardando avaliação e encerramento' },
  { kind: 'amendment', status: 'approved', title: 'Termos aditivos aprovados — aguardando a entrega do aditivo assinado' },
  { kind: 'termination', status: 'approved', title: 'Rescisões aprovadas — aguardando a entrega da rescisão assinada' },
  { kind: 'equivalence', status: 'pre_approved', title: 'Equivalências com a prévia aprovada — aguardando o protocolo na Secretaria' },
  { kind: 'equivalence', status: 'decided', title: 'Equivalências com parecer — aguardando a ficha assinada' },
  { kind: 'tce', status: 'changes_requested', title: 'TCEs com o aluno para correção' },
  { kind: 'pae', status: 'changes_requested', title: 'PAEs com o aluno para correção' },
  { kind: 'report', status: 'changes_requested', title: 'Relatórios parciais com o aluno para correção' },
  { kind: 'final', status: 'changes_requested', title: 'Relatórios finais com o aluno para correção' },
  { kind: 'amendment', status: 'changes_requested', title: 'Termos aditivos com o aluno para correção' },
  { kind: 'termination', status: 'changes_requested', title: 'Rescisões com o aluno para correção' },
  { kind: 'equivalence', status: 'changes_requested', title: 'Pedidos de equivalência com o aluno para correção' },
  { kind: 'equivalence', status: 'returned', title: 'Equivalências devolvidas — aguardando novo protocolo' },
]

/** T016/T017/T031: fila de documentos do curso por situação (por processo e prazo: CoordinatorProcessesPage, T019). */
function DocumentQueue({ names }: { names: Map<string, string> }) {
  const queue = useCoordinatorQueue(true)
  if (queue.isPending) return null
  if (queue.error) return <p role="alert" className="error">Não foi possível carregar os documentos.</p>
  return (
    <section className="card">
      <p className="small">
        <Link to="/coordenador/processos">Ver todos os processos por situação e prazo →</Link>
      </p>
      {QUEUE.map(({ kind, status, title, empty }) => {
        // Relatório final aprovado ou assinado só fica na fila até o estágio ser encerrado.
        const items = queue.data.filter(
          (t) => t.kind === kind && t.status === status && !(kind === 'final' && t.case_status === 'completed'),
        )
        if (items.length === 0 && !empty) return null
        return (
          <div key={`${kind}-${status}`}>
            <h2>
              {title} ({items.length})
            </h2>
            {items.length === 0 ? (
              <p className="muted small">{empty}</p>
            ) : (
              <ul>
                {items.map((t) => (
                  <li key={t.id}>
                    <Link to={`/coordenador/processos/${t.case_id}/${queuePath(t)}`}>
                      {(t.student?.ra && names.get(t.student.ra)) || t.student?.full_name || 'Aluno'} {t.student?.ra && `(RA ${t.student.ra})`}
                    </Link>
                    {t.submitted_at && <span className="muted small"> · enviado em {fmtDate(t.submitted_at)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </section>
  )
}
