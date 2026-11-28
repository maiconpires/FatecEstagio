// Dados fictícios. Preenche os templates reais com o retorno simulado da rpc generate_tce.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fillTemplate } from '../../lib/docgen/render.ts'
import { buildTceDocument, officialCourseName, type GeneratedTce } from './tceDocument.ts'

const TEMPLATES_DIR = new URL('../../../templates/', import.meta.url)

const base: GeneratedTce = {
  annex_type: 'B',
  company_tax_id_type: 'cnpj',
  status: 'approved',
  generated_at: '2026-11-26T12:00:00Z',
  student: {
    ra: '1200482123099',
    full_name: 'Fulano de Tal',
    rg: '12.345.678-9',
    course: 'ANÁLISE E DESENV. DE SISTEMAS',
    address_street: 'Av. Brasil, 200',
    address_district: 'Jd. América',
    address_city: 'Mococa',
    address_state: 'SP',
    address_zip: '13730-000',
  },
  company: {
    legal_name: 'Empresa Exemplo Ltda',
    tax_id_value: '11222333000181',
    address: 'Rua das Flores, 100',
    address_district: 'Centro',
    address_zip: '13730-001',
    address_city: 'Mococa',
    address_state: 'SP',
    legal_rep_name: 'Carla Representante',
    legal_rep_role: 'Gerente de RH',
    legal_rep_cpf: '11144477735',
  },
  tce: {
    work_start: '08:00:00',
    work_end: '14:00:00',
    break_start: '11:00:00',
    break_end: '11:15:00',
    last_weekday: 'fri',
    weekly_hours: 30,
    monthly_stipend: 1200,
    insurance_policy_number: 'AP-998877',
    insurance_company: 'Seguradora Exemplo S.A.',
    start_date: '2027-02-01',
    end_date: '2027-07-31',
  },
  institution: {
    unit_coordinator_name: 'Coordenador Exemplo',
    unit_coordinator_cpf: '000.111.222-33',
    unit_coordinator_email: 'unidade@exemplo.gov.br',
    signature_place: 'Mococa/SP',
  },
}

const TODAY = new Date(2027, 0, 25)

function renderText(g: GeneratedTce) {
  const doc = buildTceDocument(g, TODAY)
  const text = fillTemplate(readFileSync(new URL(doc.templateFile, TEMPLATES_DIR)), doc.data).getFullText()
  return { doc, text }
}

describe('buildTceDocument', () => {
  it('Anexo B: preenche o template com os dados formatados', () => {
    const { doc, text } = renderText(base)
    expect(doc.templateFile).toBe('tce-anexo-b.docx')
    expect(doc.fileName).toBe('TCE-Anexo-B-1200482123099.docx')
    expect(text).toContain('Empresa Exemplo Ltda, inscrita no CNPJ sob o nº 11.222.333/0001-81')
    expect(text).toContain('situada à rua das Flores, 100 – Centro – Mococa/SP – CEP 13730-001')
    expect(text).toContain('portador do CPF 111.444.777-35')
    expect(text).toContain('Fulano de Tal, RG nº 12.345.678-9, residente à Av. Brasil, 200 – Jd. América – CEP 13730-000, na cidade de Mococa/SP')
    expect(text).toContain('Curso Superior de Tecnologia em Análise e Desenvolvimento de Sistemas')
    expect(text).toContain('das 08h00 às 14h00, com intervalo das refeições das 11h00 às 11h15, de 2ª a 6ª feira, perfazendo 30 (trinta) horas semanais')
    expect(text).toContain('vigência de 01/02/2027')
    expect(text).toContain('R$ 1.200,00 (mil e duzentos reais)')
    expect(text).toContain('Apólice de Seguro nº AP-998877, da Seguradora Seguradora Exemplo S.A.')
    expect(text).toContain('Mococa/SP, 25 de janeiro de 2027')
    expect(text).toContain('Coordenador Exemplo')
    // Assinaturas: nome + rótulo; pela concedente assina o representante (spec §8, 2026-11-28).
    expect(text).toContain('Fulano de TalESTAGIÁRIOCarla RepresentanteCONCEDENTE DE ESTÁGIOCoordenador Exemplo')
    expect(text).not.toMatch(/\{[a-z_]+\}/)
  })

  it('Anexo C – CPF: sem bolsa, sábado e horas não arredondadas', () => {
    const g: GeneratedTce = {
      ...base,
      annex_type: 'C',
      company_tax_id_type: 'cpf',
      company: { ...base.company, tax_id_value: '11144477735', address: 'Avenida Central, 5' },
      tce: { ...base.tce, monthly_stipend: null, last_weekday: 'sat', weekly_hours: '20' },
    }
    const { doc, text } = renderText(g)
    expect(doc.templateFile).toBe('tce-anexo-c-cpf.docx')
    expect(doc.data).not.toHaveProperty('bolsa_valor')
    expect(text).toContain('inscrita no CPF sob o nº 111.444.777-35')
    expect(text).toContain('situada à rua Avenida Central, 5')
    expect(text).toContain('de 2ª a sábado, perfazendo 20 (vinte) horas semanais')
  })

  it('sem intervalo: o trecho do modelo fica com "--h--"', () => {
    const { text } = renderText({ ...base, tce: { ...base.tce, work_end: '13:00:00', break_start: null, break_end: null, last_weekday: 'sat' } })
    expect(text).toContain('das 08h00 às 13h00, com intervalo das refeições das --h-- às --h--, de 2ª a sábado')
  })

  it('campo obrigatório vazio bloqueia o documento', () => {
    expect(() => buildTceDocument({ ...base, student: { ...base.student, rg: ' ' } }, TODAY)).toThrow(/RG do aluno/)
    expect(() => buildTceDocument({ ...base, tce: { ...base.tce, monthly_stipend: null } }, TODAY)).toThrow(/bolsa/)
  })

  it('curso sem nome oficial bloqueia o documento', () => {
    expect(() => buildTceDocument({ ...base, student: { ...base.student, course: 'CURSO X' } }, TODAY)).toThrow(/nome oficial/)
  })

  it('anexo remunerado com concedente CPF não tem modelo', () => {
    expect(() => buildTceDocument({ ...base, company_tax_id_type: 'cpf' }, TODAY)).toThrow(/modelo oficial/)
  })
})

describe('officialCourseName', () => {
  it.each([
    ['ANÁLISE E DESENV. DE SISTEMAS', 'Análise e Desenvolvimento de Sistemas'],
    ['ADS AMS', 'Análise e Desenvolvimento de Sistemas'],
    ['ads  ams', 'Análise e Desenvolvimento de Sistemas'],
    ['Gestão Empresarial', 'Gestão Empresarial'],
    ['GESTAO RH', 'Gestão de Recursos Humanos'],
  ])('%s → %s', (siga, official) => expect(officialCourseName(siga)).toBe(official))

  it('desconhecido ou vazio → null', () => {
    expect(officialCourseName('CURSO X')).toBeNull()
    expect(officialCourseName(null)).toBeNull()
  })
})
