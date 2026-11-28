import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabaseClient.ts'
import type { CaseStatus } from '../cases/annex.ts'
import { daysBetween, nextReportSuggestion } from '../reports/reportsData.ts'

type DocStatus = 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'signed'

/** Processo do curso com o necessário para a fila (T019, RF-05). Sem dados pessoais além de nome/RA. */
export type CaseProcess = {
  id: string
  status: CaseStatus
  created_at: string
  valid_start_date: string | null
  /** RN-TATCE-03: término atualizado por aditivo (Fase 4); sem aditivo vale o do TCE. */
  current_end_date: string | null
  final_result: 'approved' | 'rejected' | null
  student: { full_name: string | null; ra: string | null } | null
  tce: { status: DocStatus; start_date: string | null; end_date: string | null } | null
  pae: { status: DocStatus } | null
  partials: { id: string; status: DocStatus; period_end: string | null }[]
  final: { status: DocStatus } | null
  evaluation: { company_result: 'approved' | 'rejected' } | null
}

// internship_cases tem duas FKs para profiles (student_id e closed_by): a ligação precisa ser explícita.
const PROCESS_SELECT =
  'id, status, created_at, valid_start_date, current_end_date, final_result, ' +
  'student:profiles!internship_cases_student_id_fkey(full_name, ra), ' +
  'tce_documents(status, start_date, end_date), pae_documents(status), ' +
  'partial_reports(id, status, period_end), final_reports(status), performance_evaluations(company_result)'

type ProcessRow = Omit<CaseProcess, 'tce' | 'pae' | 'partials' | 'final' | 'evaluation'> & {
  tce_documents: unknown
  pae_documents: unknown
  partial_reports: CaseProcess['partials'] | null
  final_reports: unknown
  performance_evaluations: unknown
}

// 1:1 (case_id unique): o PostgREST pode devolver objeto ou lista.
const one = <T,>(v: unknown): T | null => (Array.isArray(v) ? ((v[0] as T) ?? null) : ((v as T) ?? null))

export const toProcess = ({
  tce_documents,
  pae_documents,
  partial_reports,
  final_reports,
  performance_evaluations,
  ...c
}: ProcessRow): CaseProcess => ({
  ...c,
  tce: one(tce_documents),
  pae: one(pae_documents),
  partials: partial_reports ?? [],
  final: one(final_reports),
  evaluation: one(performance_evaluations),
})

/** Processos do curso do coordenador. O recorte por curso é da RLS (is_case_coordinator), não do front. */
export function useCourseProcesses(enabled: boolean) {
  return useQuery({
    queryKey: ['coordinator-processes'],
    enabled: enabled && !!supabase,
    queryFn: async (): Promise<CaseProcess[]> => {
      const { data, error } = await supabase!
        .from('internship_cases')
        .select(PROCESS_SELECT)
        .eq('modality', 'conventional')
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data as unknown as ProcessRow[]).map(toProcess)
    },
  })
}

// ---------------------------------------------------------------- etapa e prazos
export type Stage = {
  /** O que falta no fluxo, em linguagem do coordenador. */
  label: string
  /** Quem precisa agir agora. */
  who: 'coordinator' | 'student' | 'none'
  /** Tela de análise do documento da etapa (relativa a /coordenador/processos/:id). */
  path: string | null
}

export const isClosed = (p: Pick<CaseProcess, 'status'>) => p.status === 'completed' || p.status === 'terminated_early'

/** Término da vigência em vigor: o do aditivo (current_end_date) ou o do TCE. */
export const endDateOf = (p: Pick<CaseProcess, 'current_end_date' | 'tce'>) => p.current_end_date ?? p.tce?.end_date ?? null

/**
 * Próxima etapa do processo, na ordem do fluxo (spec §6): TCE até assinado, PAE até aprovado,
 * relatórios parciais pendentes, relatório final, avaliação e encerramento.
 */
export function processStage(p: CaseProcess): Stage {
  if (p.status === 'completed') {
    return { label: `Encerrado — ${p.final_result === 'rejected' ? 'reprovado' : 'aprovado'}`, who: 'none', path: null }
  }
  if (p.status === 'terminated_early') return { label: 'Rescindido', who: 'none', path: null }

  const tce = p.tce?.status ?? 'draft'
  if (tce === 'submitted') return { label: 'TCE aguardando sua análise', who: 'coordinator', path: 'tce' }
  if (tce === 'draft') return { label: 'TCE em preenchimento', who: 'student', path: p.tce ? 'tce' : null }
  if (tce === 'changes_requested') return { label: 'TCE em correção', who: 'student', path: 'tce' }

  // O PAE pode ser analisado com o TCE já aprovado, antes de o assinado chegar.
  const pae = p.pae?.status ?? 'draft'
  if (pae === 'submitted') return { label: 'PAE aguardando sua análise', who: 'coordinator', path: 'pae' }
  if (tce === 'approved') return { label: 'Aguardando a entrega do TCE assinado', who: 'student', path: 'tce' }
  if (pae === 'draft') return { label: 'PAE em preenchimento', who: 'student', path: p.pae ? 'pae' : null }
  if (pae === 'changes_requested') return { label: 'PAE em correção', who: 'student', path: 'pae' }

  const partial = (s: DocStatus) => p.partials.find((r) => r.status === s)
  const pendingPartial = partial('submitted')
  if (pendingPartial) {
    return { label: 'Relatório parcial aguardando sua análise', who: 'coordinator', path: `relatorios/${pendingPartial.id}` }
  }
  const final = p.final?.status
  if (final === 'submitted') return { label: 'Relatório final aguardando sua análise', who: 'coordinator', path: 'relatorio-final' }
  const fixingPartial = partial('changes_requested')
  if (fixingPartial) return { label: 'Relatório parcial em correção', who: 'student', path: `relatorios/${fixingPartial.id}` }
  if (final === 'changes_requested') return { label: 'Relatório final em correção', who: 'student', path: 'relatorio-final' }
  if (final === 'approved') {
    return p.evaluation
      ? { label: 'Pronto para encerrar', who: 'coordinator', path: 'relatorio-final' }
      : { label: 'Aguardando a avaliação da empresa', who: 'coordinator', path: 'relatorio-final' }
  }
  if (final === 'draft') return { label: 'Relatório final em preenchimento', who: 'student', path: null }
  return { label: 'Em atividade', who: 'student', path: null }
}

export type Deadlines = {
  end: string | null
  /** Dias até o término da vigência (negativo: já terminou). */
  daysToEnd: number | null
  /** RN-RP-01: relatório parcial devido nos próximos 30 dias ou atrasado. */
  partialDue: { due: string; overdue: boolean } | null
}

export function processDeadlines(p: CaseProcess, today: string): Deadlines {
  const end = endDateOf(p)
  if (isClosed(p)) return { end, daysToEnd: null, partialDue: null }
  const suggestion = nextReportSuggestion(p.valid_start_date, p.partials, today, end)
  return {
    end,
    daysToEnd: end ? daysBetween(today, end) : null,
    partialDue: suggestion && { due: suggestion.due, overdue: suggestion.overdue },
  }
}

// ---------------------------------------------------------------- filtros
export type SituationFilter = 'in_progress' | 'awaiting_me' | CaseStatus | 'all'
export type DeadlineFilter = 'any' | 'ending_soon' | 'ended' | 'partial_due'

/** RF-05: "TCEs vencendo em 20 dias" (RN-TATCE-01 usa o mesmo prazo para o aditivo). */
export const ENDING_SOON_DAYS = 20

export function matchesSituation(p: CaseProcess, stage: Stage, f: SituationFilter) {
  if (f === 'all') return true
  if (f === 'in_progress') return !isClosed(p)
  if (f === 'awaiting_me') return stage.who === 'coordinator'
  return p.status === f
}

export function matchesDeadline(d: Deadlines, f: DeadlineFilter) {
  if (f === 'any') return true
  if (f === 'partial_due') return d.partialDue !== null
  if (d.daysToEnd === null) return false
  return f === 'ended' ? d.daysToEnd < 0 : d.daysToEnd >= 0 && d.daysToEnd <= ENDING_SOON_DAYS
}

/** Quem espera o coordenador vem primeiro; depois o término mais próximo; sem término por último. */
export function compareProcesses(
  a: { stage: Stage; deadlines: Deadlines; name: string },
  b: { stage: Stage; deadlines: Deadlines; name: string },
) {
  const mine = Number(b.stage.who === 'coordinator') - Number(a.stage.who === 'coordinator')
  if (mine) return mine
  const da = a.deadlines.daysToEnd ?? Infinity
  const db = b.deadlines.daysToEnd ?? Infinity
  if (da !== db) return da - db
  return a.name.localeCompare(b.name, 'pt-BR')
}
