import { describe, expect, it } from 'vitest'
import { courseCoverage, describeEvent, sortCoordinators, statusLabel, type AdminEvent, type CoordinatorRow } from './coordinatorsData.ts'

const row = (over: Partial<CoordinatorRow>): CoordinatorRow => ({
  profile_id: 'p1',
  email: 'a@fatec.sp.gov.br',
  full_name: 'Ana',
  courses: ['ADS'],
  status: 'active',
  signed_up: true,
  last_sign_in_at: null,
  since: '2026-12-01T10:00:00Z',
  ...over,
})

describe('courseCoverage', () => {
  it('separa ativos e convidados por curso e ignora desativados', () => {
    const cov = courseCoverage(
      [
        { course: 'GE', student_count: 10 },
        { course: 'ADS', student_count: 30 },
      ],
      [
        row({ full_name: 'Ana', courses: ['ADS'] }),
        row({ full_name: 'Bia', courses: ['ADS', 'GE'], status: 'invited', profile_id: null }),
        row({ full_name: 'Caio', courses: ['GE'], status: 'inactive' }),
      ],
    )
    expect(cov).toEqual([
      { course: 'ADS', student_count: 30, active: ['Ana'], invited: ['Bia'] },
      { course: 'GE', student_count: 10, active: [], invited: ['Bia'] },
    ])
  })

  it('mostra curso atribuído que saiu do cadastro, com 0 alunos', () => {
    const cov = courseCoverage([], [row({ courses: ['Antigo'] })])
    expect(cov).toEqual([{ course: 'Antigo', student_count: 0, active: ['Ana'], invited: [] }])
  })
})

describe('sortCoordinators / statusLabel', () => {
  it('ordena ativos, convites e desativados, por nome', () => {
    const sorted = sortCoordinators([
      row({ full_name: 'Zé', status: 'inactive' }),
      row({ full_name: 'Bia', status: 'invited' }),
      row({ full_name: 'Caio' }),
      row({ full_name: 'Álvaro' }),
    ])
    expect(sorted.map((r) => r.full_name)).toEqual(['Álvaro', 'Caio', 'Bia', 'Zé'])
  })

  it('diferencia convite sem conta de convite aguardando confirmação', () => {
    expect(statusLabel(row({ status: 'invited', signed_up: false }))).toMatch(/primeiro acesso/)
    expect(statusLabel(row({ status: 'invited', signed_up: true }))).toMatch(/confirmar o e-mail/)
    expect(statusLabel(row({ status: 'inactive' }))).toBe('Desativado')
  })
})

describe('describeEvent', () => {
  const ev = (over: Partial<AdminEvent>): AdminEvent => ({
    id: '1',
    action: 'update',
    target_profile: null,
    target_email: null,
    details: null,
    created_at: '2026-12-06T10:00:00Z',
    ...over,
  })
  const nameOf = (id: string) => (id === 'p1' ? 'Ana' : undefined)

  it('usa o nome atual do coordenador quando conhecido', () => {
    expect(describeEvent(ev({ action: 'deactivate', target_profile: 'p1' }), nameOf)).toBe('Ana desativado')
  })
  it('convite usa o nome do convite e lista os cursos', () => {
    expect(describeEvent(ev({ action: 'invite', target_email: 'b@x.com', details: { full_name: 'Bia', courses: ['ADS', 'GE'] } }), nameOf)).toBe(
      'Convite para Bia (ADS, GE)',
    )
  })
  it('sem nome cai no e-mail', () => {
    expect(describeEvent(ev({ action: 'password_reset', target_profile: 'p9', target_email: 'c@x.com' }), nameOf)).toBe(
      'Link de redefinição de senha enviado para c@x.com',
    )
  })
})
