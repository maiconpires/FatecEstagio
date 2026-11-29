import type { ReviewEvent } from '../tce/tceData.ts'
import type { CaseProcess } from './processesData.ts'

/**
 * T061: histórico do processo (review_events, RF-12) em linguagem do coordenador: de
 * qual documento é o evento, de qual situação para qual, quem fez e o motivo.
 */
const STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  submitted: 'Em análise',
  changes_requested: 'Correção solicitada',
  approved: 'Aprovado',
  signed: 'Assinado',
  decided: 'Decidido',
  pre_approved: 'Prévia aprovada',
  received: 'Documentos recebidos',
  returned: 'Devolvido para nova entrega',
  cancelled: 'Encerrado sem parecer',
  open: 'Aberto',
  active: 'Arquivado temporariamente',
  extended: 'Prorrogado',
  terminated_early: 'Rescindido',
  completed: 'Encerrado',
}

const EVALUATION_LABEL: Record<string, string> = { approved: 'Aprovado pela empresa', rejected: 'Reprovado pela empresa' }

export type DescribedEvent = {
  id: string
  at: string
  subject: string
  change: string
  reason: string | null
  who: 'Aluno' | 'Você' | 'Coordenação'
}

/** Nome do documento do evento (relatórios e aditivos numerados como na página). */
export function eventSubject(e: Pick<ReviewEvent, 'subject_table' | 'subject_id'>, p: Pick<CaseProcess, 'partials' | 'amendments'>): string {
  switch (e.subject_table) {
    case 'tce_documents':
      return 'TCE'
    case 'pae_documents':
      return 'PAE'
    case 'partial_reports': {
      const i = p.partials.findIndex((r) => r.id === e.subject_id)
      return i >= 0 ? `Relatório parcial nº ${i + 1}` : 'Relatório parcial (descartado)'
    }
    case 'final_reports':
      return 'Relatório final'
    case 'performance_evaluations':
      return 'Avaliação da empresa'
    case 'tce_amendments': {
      const a = p.amendments.find((x) => x.id === e.subject_id)
      return a ? `Termo aditivo nº ${a.sequence}` : 'Termo aditivo (descartado)'
    }
    case 'tce_terminations':
      return 'Rescisão'
    case 'equivalence_requests':
      return 'Pedido de equivalência'
    case 'internship_cases':
      return 'Processo'
    default:
      return e.subject_table
  }
}

const label = (table: string, status: string | null) =>
  status === null ? null : table === 'performance_evaluations' ? (EVALUATION_LABEL[status] ?? status) : (STATUS_LABEL[status] ?? status)

/** Eventos em ordem cronológica, descritos para leitura. */
export function describeHistory(
  events: ReviewEvent[],
  p: Pick<CaseProcess, 'partials' | 'amendments' | 'student_id'>,
  viewerId: string | undefined,
): DescribedEvent[] {
  return [...events]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .map((e) => {
      const from = label(e.subject_table, e.from_status)
      const to = label(e.subject_table, e.to_status) ?? e.to_status
      return {
        id: e.id,
        at: e.created_at,
        subject: eventSubject(e, p),
        change: from && from !== to ? `${from} → ${to}` : to,
        reason: e.reason,
        who: e.actor_id === p.student_id ? 'Aluno' : e.actor_id === viewerId ? 'Você' : 'Coordenação',
      }
    })
}
