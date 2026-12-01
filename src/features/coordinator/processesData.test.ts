import { describe, expect, it } from 'vitest'
import {
  compareProcesses,
  matchesDeadline,
  matchesSituation,
  processDeadlines,
  processStage,
  toProcess,
  type CaseProcess,
} from './processesData.ts'

const base: CaseProcess = {
  id: 'c1',
  status: 'open',
  created_at: '2027-01-10T12:00:00Z',
  valid_start_date: null,
  current_end_date: null,
  final_result: null,
  student: { full_name: 'Ana', ra: '1' },
  tce: null,
  pae: null,
  partials: [],
  final: null,
  evaluation: null,
  amendments: [],
  termination: null,
  modality: 'conventional',
  equivalence: null,
}
const signed = (over: Partial<CaseProcess> = {}): CaseProcess => ({
  ...base,
  status: 'active',
  valid_start_date: '2027-02-01',
  tce: { status: 'signed', start_date: '2027-02-01', end_date: '2028-01-31' },
  pae: { status: 'signed' },
  ...over,
})
const stage = (p: CaseProcess) => processStage(p).label

describe('processStage', () => {
  it('segue o fluxo do TCE', () => {
    expect(stage(base)).toBe('TCE em preenchimento')
    expect(processStage(base).path).toBeNull()
    expect(stage({ ...base, tce: { status: 'submitted', start_date: null, end_date: null } })).toBe('TCE aguardando sua análise')
    expect(stage({ ...base, tce: { status: 'changes_requested', start_date: null, end_date: null } })).toBe('TCE em correção')
    expect(stage({ ...base, tce: { status: 'approved', start_date: null, end_date: null } })).toBe(
      'Aguardando a entrega do TCE assinado',
    )
  })

  it('PAE enviado tem prioridade sobre a espera do TCE assinado', () => {
    const p = { ...base, tce: { status: 'approved' as const, start_date: null, end_date: null }, pae: { status: 'submitted' as const } }
    expect(processStage(p)).toEqual({ label: 'PAE aguardando sua análise', who: 'coordinator', path: 'pae' })
  })

  it('TCE assinado: PAE e relatórios', () => {
    expect(stage(signed({ pae: { status: 'draft' } }))).toBe('PAE em preenchimento')
    expect(stage(signed({ pae: { status: 'changes_requested' } }))).toBe('PAE em correção')
    expect(stage(signed({ pae: { status: 'approved' } }))).toBe('Aguardando a entrega do PAE assinado')
    expect(stage(signed())).toBe('Em atividade')
    const r = signed({ partials: [{ id: 'r9', status: 'submitted', period_end: '2027-07-31' }] })
    expect(processStage(r)).toEqual({ label: 'Relatório parcial aguardando sua análise', who: 'coordinator', path: 'relatorios/r9' })
    expect(stage(signed({ partials: [{ id: 'r9', status: 'changes_requested', period_end: null }] }))).toBe(
      'Relatório parcial em correção',
    )
  })

  it('relatório final, avaliação e encerramento', () => {
    expect(stage(signed({ final: { status: 'draft' } }))).toBe('Relatório final em preenchimento')
    expect(stage(signed({ final: { status: 'submitted' } }))).toBe('Relatório final aguardando sua análise')
    expect(stage(signed({ final: { status: 'approved' } }))).toBe('Aguardando a entrega do relatório final assinado')
    expect(stage(signed({ final: { status: 'signed' } }))).toBe('Aguardando a avaliação da empresa')
    expect(stage(signed({ final: { status: 'signed' }, evaluation: { company_result: 'approved' } }))).toBe(
      'Pronto para encerrar',
    )
    expect(stage(signed({ status: 'completed', final_result: 'rejected' }))).toBe('Encerrado — reprovado')
    expect(processStage(signed({ status: 'completed', final_result: 'approved' })).who).toBe('none')
  })
})

describe('equivalência', () => {
  const eq = (over: Partial<CaseProcess>): CaseProcess => ({ ...base, modality: 'equivalence', ...over })
  it('etapas do pedido', () => {
    expect(processStage(eq({}))).toEqual({ label: 'Equivalência em preenchimento', who: 'student', path: null })
    expect(processStage(eq({ equivalence: { status: 'submitted', decision: null } }))).toEqual({
      label: 'Equivalência aguardando sua pré-análise',
      who: 'coordinator',
      path: 'equivalencia',
    })
    expect(processStage(eq({ equivalence: { status: 'pre_approved', decision: null } })).who).toBe('student')
    expect(processStage(eq({ equivalence: { status: 'returned', decision: null } })).who).toBe('student')
    expect(processStage(eq({ equivalence: { status: 'received', decision: null } }))).toEqual({
      label: 'Documentos recebidos — aguardando seu parecer',
      who: 'coordinator',
      path: 'equivalencia',
    })
    expect(stage(eq({ equivalence: { status: 'decided', decision: 'partial_equivalence' } }))).toBe(
      'Aguardando a ficha assinada (equivalente parcialmente)',
    )
    expect(stage(eq({ status: 'completed', equivalence: { status: 'signed', decision: 'not_equivalent' } }))).toBe(
      'Encerrado — não equivalente',
    )
    expect(stage(eq({ status: 'completed', final_result: 'cancelled', equivalence: { status: 'cancelled', decision: null } }))).toBe(
      'Encerrado sem parecer',
    )
    expect(processStage(eq({ status: 'completed', final_result: 'cancelled' }))).toEqual({ label: 'Encerrado sem parecer', who: 'none', path: null })
  })
})

describe('processDeadlines', () => {
  it('conta os dias até o término e usa o do aditivo quando houver', () => {
    expect(processDeadlines(signed(), '2028-01-21').daysToEnd).toBe(10)
    expect(processDeadlines(signed({ current_end_date: '2028-03-01' }), '2028-01-21').end).toBe('2028-03-01')
    expect(processDeadlines(signed(), '2028-02-05').daysToEnd).toBe(-5)
    expect(processDeadlines(base, '2028-02-05')).toEqual({ end: null, daysToEnd: null, partialDue: null, amendmentDue: false })
  })

  it('relatório parcial devido 30 dias antes dos 6 meses', () => {
    expect(processDeadlines(signed(), '2027-06-30').partialDue).toBeNull()
    expect(processDeadlines(signed(), '2027-07-15').partialDue).toEqual({ due: '2027-08-01', overdue: false })
    expect(processDeadlines(signed(), '2027-08-02').partialDue).toEqual({ due: '2027-08-01', overdue: true })
  })

  it('processo encerrado não tem prazo', () => {
    expect(processDeadlines(signed({ status: 'completed' }), '2028-02-05').daysToEnd).toBeNull()
  })
})

describe('filtros e ordem', () => {
  const today = '2028-01-21'
  it('situação', () => {
    const p = signed({ final: { status: 'submitted' } })
    expect(matchesSituation(p, processStage(p), 'awaiting_me')).toBe(true)
    expect(matchesSituation(signed(), processStage(signed()), 'awaiting_me')).toBe(false)
    const done = signed({ status: 'completed' })
    expect(matchesSituation(done, processStage(done), 'in_progress')).toBe(false)
    expect(matchesSituation(done, processStage(done), 'completed')).toBe(true)
    expect(matchesSituation(done, processStage(done), 'all')).toBe(true)
  })

  it('prazo', () => {
    const d = processDeadlines(signed(), today)
    expect(matchesDeadline(d, 'ending_soon')).toBe(true)
    expect(matchesDeadline(d, 'ended')).toBe(false)
    expect(matchesDeadline(processDeadlines(signed(), '2027-12-01'), 'ending_soon')).toBe(false)
    expect(matchesDeadline(processDeadlines(signed(), '2028-02-02'), 'ended')).toBe(true)
    expect(matchesDeadline(processDeadlines(base, today), 'ending_soon')).toBe(false)
  })

  it('vigência terminando sem aditivo (RN-TATCE-01)', () => {
    expect(processDeadlines(signed(), today).amendmentDue).toBe(true)
    const withAmendment = signed({ amendments: [{ id: 'a1', sequence: 1, status: 'submitted' }] })
    expect(processDeadlines(withAmendment, today).amendmentDue).toBe(false)
    expect(matchesDeadline(processDeadlines(withAmendment, today), 'ending_soon')).toBe(false)
    expect(processDeadlines(signed({ termination: { status: 'approved' } }), today).amendmentDue).toBe(false)
  })

  it('aditivo e rescisão em análise esperam o coordenador', () => {
    const am = signed({ amendments: [{ id: 'a1', sequence: 1, status: 'signed' }, { id: 'a2', sequence: 2, status: 'submitted' }] })
    expect(processStage(am)).toEqual({ label: 'Termo aditivo nº 2 aguardando sua análise', who: 'coordinator', path: 'aditivos/a2' })
    expect(processStage(signed({ termination: { status: 'submitted' } }))).toEqual({
      label: 'Rescisão aguardando sua análise',
      who: 'coordinator',
      path: 'rescisao',
    })
    expect(stage(signed({ termination: { status: 'approved' } }))).toBe('Aguardando a entrega da rescisão assinada')
    expect(stage(signed({ amendments: [{ id: 'a1', sequence: 1, status: 'signed' }] }))).toBe('Em atividade')
    expect(stage(signed({ status: 'terminated_early' }))).toBe('Rescindido')
  })

  it('quem espera o coordenador primeiro, depois o término mais próximo', () => {
    const row = (name: string, p: CaseProcess) => ({ name, stage: processStage(p), deadlines: processDeadlines(p, today) })
    const rows = [
      row('Sem vigência', base),
      row('Longe', signed({ current_end_date: '2028-06-30' })),
      row('Perto', signed()),
      row('Comigo', signed({ current_end_date: '2028-12-31', final: { status: 'submitted' } })),
    ]
    expect(rows.sort(compareProcesses).map((r) => r.name)).toEqual(['Comigo', 'Perto', 'Longe', 'Sem vigência'])
  })
})

describe('toProcess', () => {
  it('aceita objeto ou lista nas relações 1:1', () => {
    const p = toProcess({
      ...base,
      tce_documents: [{ status: 'draft', start_date: null, end_date: null }],
      pae_documents: { status: 'draft' },
      partial_reports: null,
      final_reports: [],
      performance_evaluations: null,
    } as never)
    expect(p.tce?.status).toBe('draft')
    expect(p.pae?.status).toBe('draft')
    expect(p.partials).toEqual([])
    expect(p.final).toBeNull()
    expect(p.evaluation).toBeNull()
  })
})
