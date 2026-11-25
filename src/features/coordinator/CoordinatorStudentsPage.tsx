import { useDeferredValue, useMemo, useState } from 'react'
import { useAuth } from '../../app/auth/authContext.ts'
import { useStudentPhotoUrls } from '../../lib/studentPhotos.ts'
import { displayName, filterStudents, useCourseStudents, type CourseStudent } from './coordinatorData.ts'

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
          <a key={e} className="small" href={`mailto:${e}`}>
            {e}
          </a>
        ))}
        {phones.length > 0 && <span className="small">{phones.join(' · ')}</span>}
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
