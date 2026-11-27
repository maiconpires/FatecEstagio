/**
 * T014: dados devolvidos pela rpc generate_tce → tags dos templates do TCE
 * (templates/README.md). Os dados do aluno vêm só de student_snapshot (RN-IMP-08).
 */
import { formatCnpj, formatCpf, formatMoney } from '../../lib/br.ts'
import { moneyToWords, numberToWords } from '../../lib/docgen/extenso.ts'
import { tceTemplateFile, type Annex, type TaxIdType } from '../cases/annex.ts'
import type { TceStatus } from './tceData.ts'

type Text = string | null

export type GeneratedTce = {
  annex_type: Annex
  company_tax_id_type: TaxIdType
  status: TceStatus
  generated_at: string | null
  student: {
    ra: string
    full_name: string
    rg: Text
    course: Text
    address_street: Text
    address_district: Text
    address_city: Text
    address_state: Text
    address_zip: Text
  }
  company: {
    legal_name: string
    tax_id_value: Text
    address: Text
    address_district: Text
    address_zip: Text
    address_city: Text
    address_state: Text
    legal_rep_name: Text
    legal_rep_role: Text
    legal_rep_cpf: Text
  }
  tce: {
    work_start: Text
    work_end: Text
    break_start: Text
    break_end: Text
    last_weekday: 'fri' | 'sat' | null
    weekly_hours: number | string | null
    monthly_stipend: number | string | null
    insurance_policy_number: Text
    insurance_company: Text
    start_date: Text
    end_date: Text
  }
  institution: {
    unit_coordinator_name: string
    unit_coordinator_cpf: string
    unit_coordinator_email: string
    signature_place: string
  }
}

// ---------------------------------------------------------------- nome oficial do curso
/** Chave de comparação: maiúsculas, sem acento, espaços simples. */
const courseKey = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()

const OFFICIAL_COURSES = [
  'Agronegócio',
  'Análise e Desenvolvimento de Sistemas',
  'Gestão da Tecnologia da Informação',
  'Gestão de Recursos Humanos',
  'Gestão Empresarial',
  'Sistemas para Internet',
]

/**
 * Curso como vem do SIGA → nome oficial que o TCE usa ("Curso Superior de Tecnologia
 * em …", templates/README.md item 3). ADS AMS é o mesmo curso, no formato articulado
 * com o ensino médio. Curso fora da tabela bloqueia a geração.
 */
const SIGA_COURSES: Record<string, string> = {
  'ANALISE E DESENV. DE SISTEMAS': 'Análise e Desenvolvimento de Sistemas',
  'ADS AMS': 'Análise e Desenvolvimento de Sistemas',
  'GESTAO RH': 'Gestão de Recursos Humanos',
  'SIST.INTERNET (ANUAL)': 'Sistemas para Internet',
  ...Object.fromEntries(OFFICIAL_COURSES.map((c) => [courseKey(c), c])),
}

export function officialCourseName(siga: string | null | undefined): string | null {
  return siga ? (SIGA_COURSES[courseKey(siga)] ?? null) : null
}

// ---------------------------------------------------------------- formatação
const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro',
  'dezembro',
]

/** "08:00:00" → "08h00" */
const hour = (t: string) => `${t.slice(0, 2)}h${t.slice(3, 5)}`
/**
 * Intervalo é opcional, mas o modelo oficial tem fixo "com intervalo das refeições das
 * … às …": sem intervalo sai "--h--" (spec §8, ajustes de 2026-11-27).
 */
const breakHour = (t: Text) => (t ? hour(t) : '--h--')
/** "2027-02-01" → "01/02/2027" */
const date = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`

const join = (...parts: Text[]) => parts.map((p) => p?.trim()).filter(Boolean).join(' – ')
const cityUf = (city: Text, uf: Text) => (city && uf ? `${city.trim()}/${uf}` : (city?.trim() ?? null))

/**
 * O modelo oficial diz "situada à rua {endereço}": tira o "Rua"/"R." do começo para
 * não sair "à rua Rua das Flores". Outros logradouros (Av., Rodovia…) ficam como estão.
 */
const withoutLeadingRua = (address: string) => address.trim().replace(/^(rua|r\.)\s+/i, '')

function taxId(type: TaxIdType, value: string) {
  if (type === 'cnpj') return formatCnpj(value)
  if (type === 'cpf') return formatCpf(value)
  return value.trim()
}

/** Valor obrigatório: a rpc já conferiu, mas o documento nunca sai com campo vazio. */
function req<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    throw new Error(`Falta ${label} para gerar o TCE.`)
  }
  return value
}

export type TceDocument = { templateFile: string; fileName: string; data: Record<string, string> }

/** Monta o documento a partir do retorno da rpc. `today` = data impressa no local da assinatura. */
export function buildTceDocument(g: GeneratedTce, today: Date): TceDocument {
  const { student: s, company: c, tce: t, institution: inst } = g
  const templateFile = tceTemplateFile(g.annex_type, g.company_tax_id_type)
  if (!templateFile) {
    throw new Error('Não há modelo oficial de TCE para esta combinação — procure a coordenação de estágio.')
  }

  const course = officialCourseName(s.course)
  if (!course) {
    throw new Error(`O curso "${s.course ?? ''}" não tem nome oficial cadastrado no sistema — avise a coordenação de estágio.`)
  }

  const weekly = Number(req(t.weekly_hours, 'as horas semanais'))
  const data: Record<string, string> = {
    concedente_nome: req(c.legal_name, 'o nome da concedente').trim(),
    concedente_documento: taxId(g.company_tax_id_type, req(c.tax_id_value, 'o documento da concedente')),
    concedente_endereco: join(
      withoutLeadingRua(req(c.address, 'o endereço da concedente')),
      c.address_district,
      cityUf(c.address_city, c.address_state),
      c.address_zip && `CEP ${c.address_zip}`,
    ),
    representante_nome: req(c.legal_rep_name, 'o nome do representante legal').trim(),
    representante_cargo: req(c.legal_rep_role, 'o cargo do representante legal').trim(),
    representante_cpf: formatCpf(req(c.legal_rep_cpf, 'o CPF do representante legal')),
    estagiario_nome: req(s.full_name, 'o nome do aluno').trim(),
    estagiario_rg: req(s.rg, 'o RG do aluno').trim(),
    estagiario_endereco: join(req(s.address_street, 'o endereço do aluno'), s.address_district, s.address_zip && `CEP ${s.address_zip}`),
    estagiario_cidade: req(cityUf(s.address_city, s.address_state), 'a cidade do aluno'),
    curso: course,
    horario_inicio: hour(req(t.work_start, 'o horário de entrada')),
    horario_fim: hour(req(t.work_end, 'o horário de saída')),
    intervalo_inicio: breakHour(t.break_start),
    intervalo_fim: breakHour(t.break_end),
    jornada_ultimo_dia: req(t.last_weekday, 'os dias da semana') === 'sat' ? 'sábado' : '6ª feira',
    horas_semanais: Number.isInteger(weekly)
      ? `${weekly} (${numberToWords(weekly)})`
      : weekly.toLocaleString('pt-BR'),
    vigencia_inicio: date(req(t.start_date, 'o início da vigência')),
    vigencia_fim: date(req(t.end_date, 'o fim da vigência')),
    apolice_numero: req(t.insurance_policy_number, 'o número da apólice').trim(),
    seguradora: req(t.insurance_company, 'a seguradora').trim(),
    local_assinatura: inst.signature_place,
    data_dia: String(today.getDate()),
    data_mes: MONTHS[today.getMonth()],
    data_ano: String(today.getFullYear()),
    unidade_coordenador_nome: inst.unit_coordinator_name,
    unidade_coordenador_cpf: inst.unit_coordinator_cpf,
    unidade_coordenador_email: inst.unit_coordinator_email,
  }
  if (g.annex_type !== 'C') {
    const stipend = Number(req(t.monthly_stipend, 'o valor da bolsa'))
    data.bolsa_valor = formatMoney(stipend)
    data.bolsa_extenso = moneyToWords(stipend)
  }

  return { templateFile, fileName: `TCE-Anexo-${g.annex_type}-${s.ra}.docx`, data }
}

// Reaproveitados pelos demais documentos (PAE…).
export { hour as formatDocHour, breakHour as formatBreakHour, date as formatDocDate, req as requireValue, MONTHS }
