import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { sendPasswordReset, supabase } from '../../lib/supabaseClient.ts'
import { publicBaseUrl } from '../guides/guides.ts'

/** Linha de admin_list_coordinators(): coordenador cadastrado ou convite pendente. */
export type CoordinatorRow = {
  /** null enquanto é só convite (sem conta vinculada). */
  profile_id: string | null
  email: string
  full_name: string
  courses: string[]
  status: 'active' | 'inactive' | 'invited'
  /** Convidado que já criou a conta e falta confirmar o e-mail. */
  signed_up: boolean
  last_sign_in_at: string | null
  /** Convite: data do convite; desativado: data da desativação; ativo: cadastro. */
  since: string
}

export type CourseRow = { course: string; student_count: number }

export type AdminEvent = {
  id: string
  action: 'invite' | 'invite_update' | 'invite_cancel' | 'linked' | 'update' | 'deactivate' | 'reactivate' | 'password_reset'
  target_profile: string | null
  target_email: string | null
  details: { full_name?: string; courses?: string[]; courses_before?: string[] } | null
  created_at: string
}

export type CourseCoverage = CourseRow & {
  active: string[]
  invited: string[]
}

/**
 * Cursos do cadastro importado com quem os coordena. Curso sem coordenador ativo deixa
 * os processos dos alunos sem revisor, por isso a tela destaca `active.length === 0`.
 * Cursos atribuídos que não estão mais no cadastro também aparecem (com 0 alunos).
 */
export function courseCoverage(courses: CourseRow[], coordinators: CoordinatorRow[]): CourseCoverage[] {
  const map = new Map<string, CourseCoverage>(courses.map((c) => [c.course, { ...c, active: [], invited: [] }]))
  for (const k of coordinators) {
    if (k.status === 'inactive') continue
    for (const course of k.courses) {
      let row = map.get(course)
      if (!row) {
        row = { course, student_count: 0, active: [], invited: [] }
        map.set(course, row)
      }
      ;(k.status === 'active' ? row.active : row.invited).push(k.full_name)
    }
  }
  return [...map.values()].sort((a, b) => a.course.localeCompare(b.course, 'pt-BR'))
}

const STATUS_ORDER = { active: 0, invited: 1, inactive: 2 } as const

/** Ativos, depois convites, depois desativados; por nome dentro de cada grupo. */
export const sortCoordinators = (rows: CoordinatorRow[]) =>
  [...rows].sort(
    (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.full_name.localeCompare(b.full_name, 'pt-BR'),
  )

export function statusLabel(r: CoordinatorRow): string {
  if (r.status === 'active') return 'Ativo'
  if (r.status === 'inactive') return 'Desativado'
  return r.signed_up ? 'Convidado — falta confirmar o e-mail' : 'Convidado — falta o primeiro acesso'
}

/** Frase do registro de alterações, com o nome conhecido do coordenador quando houver. */
export function describeEvent(e: AdminEvent, nameOf: (id: string) => string | undefined): string {
  const who = (e.target_profile && nameOf(e.target_profile)) || e.details?.full_name || e.target_email || 'coordenador'
  const courses = e.details?.courses?.length ? ` (${e.details.courses.join(', ')})` : ''
  switch (e.action) {
    case 'invite':
      return `Convite para ${who}${courses}`
    case 'invite_update':
      return `Convite de ${who} alterado${courses}`
    case 'invite_cancel':
      return `Convite para ${e.target_email ?? who} cancelado`
    case 'linked':
      return `${who} fez o primeiro acesso e virou coordenador`
    case 'update':
      return `Cadastro de ${who} alterado${courses}`
    case 'deactivate':
      return `${who} desativado`
    case 'reactivate':
      return `${who} reativado`
    case 'password_reset':
      return `Link de redefinição de senha enviado para ${who}`
  }
}

export const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'

// ---------------------------------------------------------------------------
// Consultas e ações (todas por rpc admin_*: a checagem de papel é do banco)
// ---------------------------------------------------------------------------

const KEY = ['admin-coordinators'] as const

export function useCoordinators() {
  return useQuery({
    queryKey: [...KEY, 'list'],
    enabled: !!supabase,
    queryFn: async (): Promise<CoordinatorRow[]> => {
      const { data, error } = await supabase!.rpc('admin_list_coordinators')
      if (error) throw error
      return data as CoordinatorRow[]
    },
  })
}

export function useCourses() {
  return useQuery({
    queryKey: [...KEY, 'courses'],
    enabled: !!supabase,
    queryFn: async (): Promise<CourseRow[]> => {
      const { data, error } = await supabase!.rpc('admin_list_courses')
      if (error) throw error
      return data as CourseRow[]
    },
  })
}

export function useAdminEvents() {
  return useQuery({
    queryKey: [...KEY, 'events'],
    enabled: !!supabase,
    queryFn: async (): Promise<AdminEvent[]> => {
      const { data, error } = await supabase!
        .from('admin_events')
        .select('id, action, target_profile, target_email, details, created_at')
        .order('created_at', { ascending: false })
        .limit(20)
      if (error) throw error
      return data as AdminEvent[]
    },
  })
}

/** Mutação que, ao terminar, recarrega lista, cursos e registro. */
function useAdminMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: KEY }) })
}

async function rpc<R>(name: string, args: Record<string, unknown>): Promise<R> {
  const { data, error } = await supabase!.rpc(name, args)
  if (error) throw new Error(error.message)
  return data as R
}

export type CoordinatorInput = { email: string; full_name: string; courses: string[] }

/** 'invited' | 'updated' | 'linked' (conta já existente vinculada na hora). */
export const useInviteCoordinator = () =>
  useAdminMutation((i: CoordinatorInput) =>
    rpc<'invited' | 'updated' | 'linked'>('admin_invite_coordinator', {
      p_email: i.email,
      p_full_name: i.full_name,
      p_courses: i.courses,
    }),
  )

export const useUpdateCoordinator = () =>
  useAdminMutation((i: { profile_id: string; full_name: string; courses: string[] }) =>
    rpc<void>('admin_update_coordinator', { p_profile: i.profile_id, p_full_name: i.full_name, p_courses: i.courses }),
  )

export const useCancelInvitation = () =>
  useAdminMutation((email: string) => rpc<void>('admin_cancel_invitation', { p_email: email }))

export const useSetCoordinatorActive = () =>
  useAdminMutation((i: { profile_id: string; active: boolean }) =>
    rpc<void>('admin_set_coordinator_active', { p_profile: i.profile_id, p_active: i.active }),
  )

/**
 * Registra no banco (que confere admin e coordenador ativo) e então pede ao Auth o
 * e-mail de redefinição. O admin nunca define nem vê a senha.
 */
export const useSendPasswordReset = () =>
  useAdminMutation(async (profileId: string) => {
    const email = await rpc<string>('admin_log_password_reset', { p_profile: profileId })
    // Endereço público: o link não pode apontar para o localhost do admin.
    const { error } = await sendPasswordReset(email, publicBaseUrl())
    if (error) {
      throw new Error(
        error.status === 429
          ? 'Limite de e-mails do Supabase atingido. Aguarde alguns minutos e tente de novo.'
          : 'Não foi possível enviar o e-mail de redefinição.',
      )
    }
    return email
  })
