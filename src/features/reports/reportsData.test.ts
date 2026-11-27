import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  maxHoursInPeriod,
  nextReportSuggestion,
  reportFormSchema,
  reportMissing,
  toReportForm,
  toReportRow,
  type ReportContext,
  type ReportForm,
} from './reportsData.ts'

const ctx: ReportContext = { validStart: '2027-02-01', today: '2027-12-01', tceEnd: '2028-01-31', weeklyHours: 30, periodCount: 6 }
const complete: ReportForm = {
  student_period: '5',
  period_start: '2027-02-01',
  period_end: '2027-06-30',
  hours_logged: '540',
  hiring: 'H',
  schedule_progress: 'S',
  preparation: 'P',
  activities: [{ activity: 'A', comment: 'C' }],
  difficulties: 'D',
  course_knowledge: 'K',
  new_tools: 'N',
  other_comments: '',
}
const errorsOf = (v: ReportForm) =>
  (reportFormSchema(ctx).safeParse(v).error?.issues ?? []).map((i) => `${i.path.join('.')}: ${i.message}`)

describe('datas e horas (iguais ao banco)', () => {
  it('addMonths limita o dia ao fim do mês; addDays atravessa meses', () => {
    expect(addMonths('2027-02-01', 6)).toBe('2027-08-01')
    expect(addMonths('2027-08-31', 6)).toBe('2028-02-29')
    expect(addMonths('2027-11-15', 3)).toBe('2028-02-15')
    expect(addDays('2027-01-31', 1)).toBe('2027-02-01')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })

  it('máximo de horas = horas semanais × semanas começadas', () => {
    expect(maxHoursInPeriod(30, '2027-02-01', '2027-02-07')).toBe(30)
    expect(maxHoursInPeriod(30, '2027-02-01', '2027-02-08')).toBe(60)
    expect(maxHoursInPeriod(30, '2027-02-01', '2027-06-30')).toBe(660)
  })
})

describe('reportFormSchema', () => {
  it('relatório completo é válido', () => {
    expect(errorsOf(complete)).toEqual([])
  })

  it('período: depois do início válido, até hoje, dentro do TCE, no máximo 6 meses', () => {
    expect(errorsOf({ ...complete, period_start: '2027-01-31' })).toEqual(['period_start: Começa antes do início válido do estágio'])
    expect(errorsOf({ ...complete, period_start: '2027-07-01', period_end: '2027-12-02', hours_logged: '100' })).toEqual(['period_end: Não pode terminar depois de hoje'])
    expect(errorsOf({ ...complete, period_end: '2027-08-01' })).toEqual(['period_end: O período tem no máximo 6 meses'])
    expect(errorsOf({ ...complete, period_end: '2027-07-31' })).toEqual([])
    expect(errorsOf({ ...complete, period_end: '2027-01-15' })).toContain('period_end: Término antes do início')
  })

  it('horas acima do que o TCE permite no período', () => {
    expect(errorsOf({ ...complete, hours_logged: '661' })).toEqual(['hours_logged: No máximo 660 horas neste período (30 h semanais do TCE)'])
    expect(errorsOf({ ...complete, hours_logged: '1,5' })).toEqual(['hours_logged: Horas em número inteiro'])
  })
})

describe('reportMissing (espelha partial_report_pending)', () => {
  it('completo não tem pendências; outros comentários é opcional', () => {
    expect(reportMissing(complete)).toEqual([])
  })

  it('lista o que falta', () => {
    const m = reportMissing(toReportForm(null, 4))
    expect(m).toContain('Período do relatório')
    expect(m).toContain('Como aconteceu a contratação')
    expect(m).toContain('Ao menos uma atividade desenvolvida')
    expect(m).not.toContain('Semestre ou ano que você está cursando')
    expect(reportMissing({ ...complete, activities: [{ activity: 'A', comment: '' }] })).toEqual([
      'Atividade 1: preencha a atividade e o comentário',
    ])
  })

  it('linhas em branco não são gravadas', () => {
    expect(toReportRow({ ...complete, activities: [{ activity: 'A', comment: 'C' }, { activity: '', comment: '' }] }).activities).toHaveLength(1)
  })
})

describe('nextReportSuggestion (RN-RP-01)', () => {
  it('avisa 30 dias antes de completar 6 meses sem relatório', () => {
    expect(nextReportSuggestion('2027-02-01', [], '2027-07-01', '2028-01-31')).toBeNull()
    expect(nextReportSuggestion('2027-02-01', [], '2027-07-02', '2028-01-31')).toEqual({ from: '2027-02-01', due: '2027-08-01', overdue: false })
    expect(nextReportSuggestion('2027-02-01', [], '2027-08-01', '2028-01-31')?.overdue).toBe(true)
  })

  it('conta a partir do fim do último período relatado', () => {
    expect(nextReportSuggestion('2027-02-01', [{ period_end: '2027-06-30' }], '2027-12-15', '2028-06-30')).toEqual({
      from: '2027-07-01',
      due: '2028-01-01',
      overdue: false,
    })
  })

  it('sem sugestão se a vigência acaba antes (vem o relatório final) ou sem início válido', () => {
    expect(nextReportSuggestion('2027-02-01', [], '2027-07-15', '2027-07-31')).toBeNull()
    expect(nextReportSuggestion(null, [], '2027-07-15', '2028-01-31')).toBeNull()
  })
})
