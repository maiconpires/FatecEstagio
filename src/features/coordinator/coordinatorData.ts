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
