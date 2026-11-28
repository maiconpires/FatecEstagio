/**
 * T017: dados devolvidos pelas rpcs pae_document_data/generate_pae → tags do template
 * do PAE (templates/README.md). Aluno, concedente, horário, bolsa e vigência vêm da
 * cópia aprovada do TCE; o resto é do próprio PAE.
 */
import { formatMoney } from '../../lib/br.ts'
import { moneyToWords } from '../../lib/docgen/extenso.ts'
import type { Annex } from '../cases/annex.ts'
import {
  MONTHS,
  formatBreakHour,
  formatDocDate,
  formatDocHour,
  officialCourseName,
  requireValue as req,
  type GeneratedTce,
} from '../tce/tceDocument.ts'

export type PaeStatus = 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'signed'

export type ScheduleItem = {
  activity: string
  description: string
  expected_result: string
  /** "AAAA-MM" */
  period_start: string
  period_end: string
}

type Text = string | null

export type PaeDocumentData = {
  status: PaeStatus
  tce_status: string
  is_mandatory: boolean
  /** Semestre (ou ano, em curso anual como o ADS AMS) informado na abertura do processo. */
  period: { number: number | null; kind: 'semester' | 'year' }
  annex_type: Annex
  student: GeneratedTce['student'] & {
    semester: Text
    phone1: Text
    phone2: Text
    preferred_phone: Text
    email_institutional: Text
    email1: Text
    preferred_email: Text
  }
  company: GeneratedTce['company'] & { phone: Text; email: Text; website: Text }
  tce: GeneratedTce['tce']
  pae: {
    department: Text
    supervisor_name: Text
    supervisor_role: Text
    supervisor_phone: Text
    supervisor_email: Text
    plan_defined_on: Text
    schedule_items: ScheduleItem[]
    generated_at: Text
  }
  pending: string[]
}

/** "4º" (semestre) ou "2º ano" (curso anual). */
export const formatPeriodOfStudy = (p: PaeDocumentData['period']) =>
  p.number === null ? null : p.kind === 'year' ? `${p.number}º ano` : `${p.number}º`

/** Campo opcional do modelo: traço quando vazio (templates/README.md). */
const opt = (v: Text) => (v && v.trim() ? v.trim() : '—')
/** Linha para preencher à mão (período real de execução). */
const HAND = '___/___/______'

const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3))

/** "2027-02" → "fev/2027" */
export const formatMonth = (ym: string) => `${SHORT_MONTHS[Number(ym.slice(5, 7)) - 1]}/${ym.slice(0, 4)}`

/** Período de uma atividade: "fev/2027" ou "fev/2027 a abr/2027". */
export const formatPeriod = (start: string, end: string) =>
  start === end ? formatMonth(start) : `${formatMonth(start)} a ${formatMonth(end)}`

export type PaeDocument = { templateFile: string; fileName: string; data: Record<string, unknown> }

export function buildPaeDocument(d: PaeDocumentData): PaeDocument {
  const { student: s, company: c, tce: t, pae: p } = d
  const course = officialCourseName(s.course)
  if (!course) {
    throw new Error(`O curso "${s.course ?? ''}" não tem nome oficial cadastrado no sistema — avise a coordenação de estágio.`)
  }
  if (p.schedule_items.length === 0) throw new Error('Falta ao menos uma atividade no cronograma para gerar o PAE.')
  const paid = d.annex_type !== 'C'
  const stipend = paid ? Number(req(t.monthly_stipend, 'o valor da bolsa')) : null

  const data: Record<string, unknown> = {
    estagiario_ra: s.ra,
    estagiario_nome: req(s.full_name, 'o nome do aluno').trim(),
    curso: course,
    semestre: req(formatPeriodOfStudy(d.period), 'o semestre (ou ano) do processo'),
    estagiario_endereco: req(s.address_street, 'o endereço do aluno').trim(),
    estagiario_bairro: opt(s.address_district),
    estagiario_telefone: opt(s.preferred_phone || s.phone1 || s.phone2),
    estagiario_cep: opt(s.address_zip),
    estagiario_cidade: req(s.address_city, 'a cidade do aluno').trim(),
    estagiario_uf: opt(s.address_state),
    estagiario_email: opt(s.preferred_email || s.email_institutional || s.email1),
    concedente_nome: req(c.legal_name, 'o nome da concedente').trim(),
    setor_estagio: req(p.department, 'a divisão ou departamento').trim(),
    concedente_endereco: req(c.address, 'o endereço da concedente').trim(),
    concedente_bairro: opt(c.address_district),
    concedente_telefone: opt(c.phone),
    concedente_cep: opt(c.address_zip),
    concedente_cidade: opt(c.address_city),
    concedente_uf: opt(c.address_state),
    concedente_email: opt(c.email),
    concedente_site: opt(c.website),
    supervisor_nome: req(p.supervisor_name, 'o nome do supervisor').trim(),
    supervisor_cargo: req(p.supervisor_role, 'o cargo do supervisor').trim(),
    supervisor_telefone: req(p.supervisor_phone, 'o telefone do supervisor').trim(),
    supervisor_email: req(p.supervisor_email, 'o e-mail do supervisor').trim(),
    marca_obrigatorio: d.is_mandatory ? ' X ' : '   ',
    marca_nao_obrigatorio: d.is_mandatory ? '   ' : ' X ',
    periodo_previsto_inicio: formatDocDate(req(t.start_date, 'o início da vigência')),
    periodo_previsto_fim: formatDocDate(req(t.end_date, 'o fim da vigência')),
    bolsa_valor: stipend === null ? '—' : formatMoney(stipend),
    bolsa_extenso: stipend === null ? 'não remunerado' : moneyToWords(stipend),
    periodo_real_inicio: HAND,
    periodo_real_fim: HAND,
    horario_inicio: formatDocHour(req(t.work_start, 'o horário de entrada')),
    horario_fim: formatDocHour(req(t.work_end, 'o horário de saída')),
    intervalo_inicio: formatBreakHour(t.break_start),
    intervalo_fim: formatBreakHour(t.break_end),
    jornada_ultimo_dia: req(t.last_weekday, 'os dias da semana') === 'sat' ? 'sábado' : '6ª feira',
    atividades: p.schedule_items.map((i) => ({
      atividade: req(i.activity, 'o nome da atividade').trim(),
      descricao: req(i.description, 'a descrição da atividade').trim(),
      resultado: req(i.expected_result, 'o resultado esperado').trim(),
      periodo: formatPeriod(req(i.period_start, 'o período'), req(i.period_end, 'o período')),
    })),
    data_definicao_plano: formatDocDate(req(p.plan_defined_on, 'a data em que o plano foi definido')),
  }
  return { templateFile: 'pae-anexo-a1.docx', fileName: `PAE-${s.ra}.docx`, data }
}
