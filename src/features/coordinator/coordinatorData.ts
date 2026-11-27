import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabaseClient.ts'

/** Só o necessário para identificar e contatar o aluno (sem CPF/RG: minimização). */
export type CourseStudent = {
  ra: string
  full_name: string
  social_name: string | null
  email_institutional: string | null
  email1: string | null
  email2: string | null
  phone1: string | null
  phone2: string | null
  semester: string | null
  /** Já fez o primeiro acesso (conta vinculada ao RA). */
  linked: boolean
}

/**
 * Alunos do curso do coordenador. O filtro por curso é da RLS
 * (student_roster_select_coordinator), não do front.
 */
export function useCourseStudents(enabled: boolean) {
  return useQuery({
    queryKey: ['course-students'],
    enabled: enabled && !!supabase,
    queryFn: async (): Promise<CourseStudent[]> => {
      const { data, error } = await supabase!
        .from('student_roster')
        .select('ra, full_name, social_name, email_institutional, email1, email2, phone1, phone2, semester, profile_id')
        .order('full_name')
      if (error) throw error
      return data.map(({ profile_id, ...s }) => ({ ...s, linked: profile_id !== null }))
    },
  })
}

/** Nome social prevalece quando existe (tratamento pelo nome social). */
export const displayName = (s: Pick<CourseStudent, 'full_name' | 'social_name'>) => s.social_name || s.full_name

/** Minúsculas, sem acento: "João" casa com "joao". */
export const normalizeSearch = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

/** Cada palavra da busca precisa aparecer no nome, nome social, RA ou e-mails. */
export function filterStudents<T extends CourseStudent>(students: T[], query: string): T[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean)
  if (terms.length === 0) return students
  return students.filter((s) => {
    const hay = normalizeSearch(
      [s.full_name, s.social_name, s.ra, s.email_institutional, s.email1, s.email2].filter(Boolean).join(' '),
    )
    return terms.every((t) => hay.includes(t))
  })
}

export type QueueItem = {
  kind: 'tce' | 'pae' | 'report' | 'final'
  /** id do documento (o relatório parcial é 1:N; TCE e PAE são 1:1 com o processo). */
  id: string
  case_id: string
  status: 'submitted' | 'changes_requested' | 'approved' | 'signed'
  submitted_at: string | null
  /** Situação do processo (o relatório final aprovado sai da fila quando o estágio é encerrado). */
  case_status: string | null
  student: { full_name: string | null; ra: string | null } | null
}

type QueueRow = Omit<QueueItem, 'kind' | 'student' | 'case_status'> & {
  case: { status: string; student: QueueItem['student'] } | null
}

// internship_cases tem duas FKs para profiles (student_id e closed_by): a ligação precisa ser explícita.
const QUEUE_SELECT =
  'id, case_id, status, submitted_at, case:internship_cases(status, student:profiles!internship_cases_student_id_fkey(full_name, ra))'

/**
 * TCEs, PAEs e relatórios parciais do curso que já saíram do rascunho (T016/T017). O recorte por curso é da
 * RLS (is_case_coordinator), não do front.
 */
export function useCoordinatorQueue(enabled: boolean) {
  return useQuery({
    queryKey: ['coordinator-queue'],
    enabled: enabled && !!supabase,
    queryFn: async (): Promise<QueueItem[]> => {
      const [tces, paes, reports, finals] = await Promise.all(
        (['tce_documents', 'pae_documents', 'partial_reports', 'final_reports'] as const).map((table) =>
          supabase!.from(table).select(QUEUE_SELECT).neq('status', 'draft').order('submitted_at', { ascending: true }),
        ),
      )
      if (tces.error) throw tces.error
      if (paes.error) throw paes.error
      if (reports.error) throw reports.error
      if (finals.error) throw finals.error
      const map = (kind: QueueItem['kind'], rows: unknown) =>
        (rows as QueueRow[]).map(({ case: c, ...t }) => ({ ...t, kind, case_status: c?.status ?? null, student: c?.student ?? null }))
      return [...map('tce', tces.data), ...map('pae', paes.data), ...map('report', reports.data), ...map('final', finals.data)]
    },
  })
}
