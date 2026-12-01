// Dados fictícios. Relatório final: template real, troca da imagem do organograma,
// formulário e aviso de horas (RN-RF-02).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import PizZip from 'pizzip'
import { fillTemplate } from '../../lib/docgen/render.ts'
import { fitEmu, imageSize, replacePicture } from '../../lib/docgen/image.ts'
import { ORG_CHART_PICTURE, buildFinalReportDocument, hoursWarning, type FinalReportData } from './finalReportDocument.ts'
import {
  finalHoursLimit,
  finalReportBlockers,
  finalReportMissing,
  finalReportSchema,
  toFinalForm,
  type FinalReportContext,
  type FinalReportForm,
} from './finalReportsData.ts'

const TEMPLATE = readFileSync(new URL('../../../templates/relatorio-final.docx', import.meta.url))

/** PNG mínimo (só assinatura + IHDR) de 800 × 400 px. */
function fakePng(w: number, h: number) {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, w)
  new DataView(b.buffer).setUint32(20, h)
  return b
}
/** JPEG mínimo: SOI + APP0 vazio + SOF0 de 300 × 600 px. */
function fakeJpeg(w: number, h: number) {
  const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03])
  new DataView(b.buffer).setUint16(11, h)
  new DataView(b.buffer).setUint16(13, w)
  return b
}

const base: FinalReportData = {
  status: 'approved',
  period_kind: 'semester',
  student: { ra: '1200482123099', full_name: 'Fulano de Tal', course: 'ADS AMS' },
  company_name: 'Empresa Exemplo Ltda',
  department: 'Tecnologia da Informação',
  supervisor_name: 'Sueli Supervisora',
  supervisor_role: 'Analista Sênior',
  pae_approved: true,
  valid_start_date: '2027-02-01',
  tce_end_date: '2028-01-31',
  org_chart: { storage_path: 'c/x', content_type: 'image/png' },
  rf01: { short_internship: false, has_approved_partial: true },
  hours_check: { partial_hours: 540, last_partial_end: '2027-06-30', pending_partials: 0, max_total: 1500, max_after_partials: 660 },
  report: {
    id: 'f1',
    case_id: 'c1',
    student_period: 6,
    period_end: '2027-12-15',
    total_hours: 1000,
    course_coordinator_name: 'Prof. Coordenador Exemplo',
    company_history: 'Fundada em 1990.',
    main_products: 'Sistemas de gestão.',
    company_objectives: 'Atender o mercado regional.',
    company_mission: 'Missão exemplo.',
    economic_sector: 'Serviços.',
    area_functions: 'Desenvolvimento de software.',
    related_courses: 'Banco de Dados; Engenharia de Software.',
    equipment: 'Computadores e servidores.',
    other_descriptions: null,
    activities_description: 'Levantamento, desenvolvimento e testes.',
    suggestions: 'Mais aulas práticas.',
    conclusion: 'O estágio foi proveitoso.',
    generated_at: null,
  },
  pending: [],
}

describe('imagem do organograma', () => {
  it('lê largura e altura de PNG e JPEG', () => {
    expect(imageSize(fakePng(800, 400), 'image/png')).toEqual({ width: 800, height: 400 })
    expect(imageSize(fakeJpeg(300, 600), 'image/jpeg')).toEqual({ width: 300, height: 600 })
    expect(() => imageSize(new Uint8Array(30), 'image/png')).toThrow()
  })

  it('cabe em 16 × 20 cm sem distorcer e sem ampliar', () => {
    const big = fitEmu({ width: 4000, height: 2000 })
    expect(big.cx).toBe(16 * 360000)
    expect(big.cy).toBe(8 * 360000)
    expect(fitEmu({ width: 100, height: 50 })).toEqual({ cx: 952500, cy: 476250 })
  })

  it('troca a imagem do desenho do template, ajusta o tamanho e registra o JPEG', () => {
    const doc = fillTemplate(TEMPLATE, buildFinalReportDocument(base, new Date(2027, 11, 20)).data)
    const zip: PizZip = doc.getZip()
    replacePicture(zip, ORG_CHART_PICTURE, fakeJpeg(300, 600), 'image/jpeg')
    const xml = zip.file('word/document.xml')!.asText()
    const { cx, cy } = fitEmu({ width: 300, height: 600 })
    expect(xml).toContain(`<wp:extent cx="${cx}" cy="${cy}"/>`)
    expect(zip.file('word/_rels/document.xml.rels')!.asText()).toContain('Target="media/organograma.jpeg"')
    expect(zip.file('word/media/organograma.jpeg')).toBeTruthy()
    expect(zip.file('[Content_Types].xml')!.asText()).toContain('Extension="jpeg" ContentType="image/jpeg"')
  })
})

describe('buildFinalReportDocument', () => {
  it('preenche capa, seções e ficha final', () => {
    const { data, fileName } = buildFinalReportDocument(base, new Date(2027, 11, 20))
    const text = fillTemplate(TEMPLATE, data).getFullText()
    expect(fileName).toBe('Relatorio-Final-1200482123099.docx')
    expect(text).toContain('obtenção do título de tecnólogo em Análise e Desenvolvimento de Sistemas')
    expect(text).toContain('Nome do Supervisor da Empresa: Sueli Supervisora')
    expect(text).toContain('Nome do Coordenador da Fatec Mococa: Prof. Coordenador Exemplo')
    expect(text).toContain('de 01/02/2027 a 15/12/2027')
    expect(text).toContain('Total de horas do estágio: 1000')
    expect(text).toContain('DEZEMBRO/2027')
    expect(text).toContain('Mococa/SP, 20 de dezembro de 2027')
    expect(text).toContain('Matrícula: 1200482123099')
    expect(text).toContain('Fundada em 1990.')
    expect(text).toContain('Outras descrições necessárias.—')
    expect(text).not.toMatch(/\{[a-z_]+\}/)
    for (const s of ['Clique ou toque aqui', 'Escolher um item', 'xx/xx/20xx', 'MÊS/ANO', 'número RA']) expect(text).not.toContain(s)
  })
})

describe('formulário e avisos', () => {
  const ctx: FinalReportContext = {
    validStart: '2027-02-01',
    tceEnd: '2028-01-31',
    weeklyHours: 30,
    periodCount: 6,
    partialHours: 0,
    lastPartialEnd: null,
  }
  const form: FinalReportForm = { ...toFinalForm(null, 6), period_end: '2027-12-15', total_hours: '1000' }
  const errorsOf = (v: FinalReportForm) => (finalReportSchema(ctx).safeParse(v).error?.issues ?? []).map((i) => `${i.path.join('.')}: ${i.message}`)

  it('término dentro do início válido e da vigência; horas até o máximo do TCE', () => {
    expect(errorsOf(form)).toEqual([])
    expect(errorsOf({ ...form, period_end: '2027-01-31' })).toEqual(['period_end: Antes do início válido do estágio'])
    expect(errorsOf({ ...form, period_end: '2028-02-01' })).toEqual(['period_end: Passa do fim da vigência do TCE'])
    // 2027-02-01 → 2027-12-15: 318 dias = 46 semanas começadas × 30 h = 1380
    expect(errorsOf({ ...form, total_hours: '1381' })).toEqual(['total_hours: No máximo 1380 horas no período (30 h semanais do TCE)'])
  })

  it('pendências na ordem do documento, com o organograma depois do setor econômico', () => {
    const m = finalReportMissing({ ...form, company_history: 'H', main_products: 'P', company_objectives: 'O', company_mission: 'M', economic_sector: 'S' }, false)
    expect(m[0]).toBe('Nome do Coordenador de Curso')
    expect(m[1]).toBe('Organograma da área (imagem)')
    expect(finalReportMissing(form, true)).not.toContain('Organograma da área (imagem)')
    expect(finalReportMissing(form, true)).not.toContain('Outras descrições necessárias')
  })

  it('RN-RF-02: aviso quando o total passa da soma dos parciais mais o máximo depois do último', () => {
    expect(hoursWarning(1000, base.hours_check)).toBeNull()
    expect(hoursWarning(1300, base.hours_check)).toMatch(/passa da soma dos relatórios parciais \(540 h\) mais o máximo possível depois do último \(660 h\)/)
    // menor que a soma dos parciais é bloqueio (finalReportBlockers), não aviso
    expect(hoursWarning(500, base.hours_check)).toBeNull()
    expect(hoursWarning(null, base.hours_check)).toBeNull()
  })

  it('RN-RF-02: o teto não fica abaixo da soma dos parciais (semanas começadas arredondam)', () => {
    // dois parciais de 8 dias (60 h cada) e o final de 16 dias (3 semanas = 90 h pelo TCE)
    const c: FinalReportContext = { ...ctx, validStart: '2027-03-01', partialHours: 120, lastPartialEnd: '2027-03-16' }
    expect(finalHoursLimit(c, '2027-03-16')).toBe(120)
    // 7 dias depois do último parcial entram mais 30 h: 120 + 30 = 150 (o TCE daria 120)
    expect(finalHoursLimit(c, '2027-03-23')).toBe(150)
    expect(finalHoursLimit({ ...c, weeklyHours: null }, '2027-03-23')).toBeNull()
    expect(finalHoursLimit({ ...ctx, validStart: '2027-03-01' }, '2027-03-16')).toBe(90)
    const f = { ...toFinalForm(null, 6), period_end: '2027-03-16', total_hours: '120' }
    expect(finalReportSchema(c).safeParse(f).success).toBe(true)
    expect(finalReportSchema(c).safeParse({ ...f, total_hours: '121' }).success).toBe(false)
  })

  it('impedimentos do envio: parcial pendente, término antes do último parcial, total abaixo da soma', () => {
    const c: FinalReportContext = { ...ctx, partialHours: 540, lastPartialEnd: '2027-06-30' }
    expect(finalReportBlockers({ period_end: '2027-12-15', total_hours: '1000' }, c, 0)).toEqual([])
    expect(finalReportBlockers({ period_end: '2027-12-15', total_hours: '540' }, c, 0)).toEqual([])
    expect(finalReportBlockers({ period_end: '2027-12-15', total_hours: '539' }, c, 0)).toEqual([
      'O total de horas não pode ser menor que a soma dos relatórios parciais aprovados (540 h).',
    ])
    expect(finalReportBlockers({ period_end: '2027-06-29', total_hours: '600' }, c, 0)).toEqual([
      'O término do estágio não pode ser anterior ao fim do último relatório parcial (30/06/2027).',
    ])
    expect(finalReportBlockers({ period_end: '2027-12-15', total_hours: '1000' }, c, 1)[0]).toMatch(/em análise ou em correção/)
    // rascunho ainda sem datas ou horas: não acusa nada
    expect(finalReportBlockers({ period_end: '', total_hours: '' }, c, 0)).toEqual([])
  })
})
