import { describe, expect, it } from 'vitest'
import type { ReviewEvent } from '../tce/tceData.ts'
import { describeHistory, eventSubject } from './caseHistory.ts'

const p = {
  student_id: 'aluno',
  partials: [
    { id: 'r1', status: 'approved' as const, period_end: null },
    { id: 'r2', status: 'draft' as const, period_end: null },
  ],
  amendments: [{ id: 'a1', sequence: 1, status: 'signed' as const }],
}
const ev = (over: Partial<ReviewEvent>): ReviewEvent => ({
  id: over.id ?? 'e',
  from_status: null,
  to_status: 'submitted',
  reason: null,
  created_at: '2027-03-01T10:00:00Z',
  subject_table: 'tce_documents',
  subject_id: 'x',
  actor_id: 'aluno',
  ...over,
})

describe('eventSubject', () => {
  it('nomeia o documento, numerando relatórios e aditivos', () => {
    expect(eventSubject(ev({ subject_table: 'partial_reports', subject_id: 'r2' }), p)).toBe('Relatório parcial nº 2')
    expect(eventSubject(ev({ subject_table: 'partial_reports', subject_id: 'zz' }), p)).toBe('Relatório parcial (descartado)')
    expect(eventSubject(ev({ subject_table: 'tce_amendments', subject_id: 'a1' }), p)).toBe('Termo aditivo nº 1')
    expect(eventSubject(ev({ subject_table: 'equivalence_requests' }), p)).toBe('Pedido de equivalência')
  })
})

describe('describeHistory', () => {
  it('ordem cronológica, mudança legível e autor', () => {
    const h = describeHistory(
      [
        ev({ id: '2', created_at: '2027-03-02T10:00:00Z', from_status: 'submitted', to_status: 'approved', actor_id: 'coord' }),
        ev({ id: '1', from_status: 'draft', to_status: 'submitted' }),
        ev({ id: '3', created_at: '2027-03-03T10:00:00Z', subject_table: 'internship_cases', from_status: 'open', to_status: 'active', actor_id: 'outro', reason: 'TCE assinado entregue' }),
      ],
      p,
      'coord',
    )
    expect(h.map((e) => [e.subject, e.change, e.who])).toEqual([
      ['TCE', 'Rascunho → Em análise', 'Aluno'],
      ['TCE', 'Em análise → Aprovado', 'Você'],
      ['Processo', 'Aberto → Arquivado temporariamente', 'Coordenação'],
    ])
    expect(h[2].reason).toBe('TCE assinado entregue')
  })

  it('avaliação da empresa e decisão refeita', () => {
    const [evaluation, redecided] = describeHistory(
      [
        ev({ id: '1', subject_table: 'performance_evaluations', from_status: null, to_status: 'rejected', actor_id: 'coord' }),
        ev({ id: '2', created_at: '2027-03-02T10:00:00Z', subject_table: 'equivalence_requests', from_status: 'decided', to_status: 'decided', actor_id: 'coord' }),
      ],
      p,
      'coord',
    )
    expect(evaluation.change).toBe('Reprovado pela empresa')
    expect(redecided.change).toBe('Decidido')
  })
})
