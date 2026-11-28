/**
 * T040–T043: dados das rpcs do Termo Aditivo (TATCE) e da Rescisão (RTCE) → tags dos
 * templates reconstruídos (templates/tatce.docx e templates/rtce.docx; README.md).
 * Os dados do aluno vêm da cópia enviada (RN-IMP-08); os da concedente, da cópia do
 * TCE assinado.
 */
import { formatCnpj, formatCpf, formatMoney } from '../../lib/br.ts'
import { moneyToWords } from '../../lib/docgen/extenso.ts'
import type { Annex, TaxIdType } from '../cases/annex.ts'
import { MONTHS, formatDocDate, officialCourseName, requireValue } from '../tce/tceDocument.ts'

export type ChangeStatus = 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'signed'
type Text = string | null
type Money = number | string | null

export type ChangeContext = {
  status: ChangeStatus
  student: { ra: string; full_name: string; cpf: Text; rg: Text; course: Text } | null
  company: {
    legal_name: string
    tax_id_value: Text
    address: Text
    address_district: Text
    address_city: Text
    address_state: Text
    address_zip: Text
    legal_rep_name: Text
    legal_rep_cpf: Text
  } | null
  tce: {
    annex_type: Annex
    company_tax_id_type: TaxIdType
    start_date: string
    end_date: string
    signed_on: Text
    monthly_stipend: Money
  }
  /** Término da vigência em vigor (último aditivo assinado ou TCE). */
  effective_end: string
  institution: { unit_coordinator_name: string; signature_place: string }
  pending: string[]
}

export type AmendmentFields = {
  id: string
  case_id: string
  sequence: number
  status: ChangeStatus
  new_start_date: Text
  new_end_date: Text
  insurance_policy_number: Text
  insurance_company: Text
  corrected_stipend: Money
  corrected_transport_aid: Money
  review_note: Text
  submitted_at: Text
  approved_at: Text
  signed_on: Text
  generated_at: Text
  updated_at: string
}

export type TerminationReason = 'clt_hired' | 'company_initiative' | 'enrollment_irregular' | 'student_initiative'

export type TerminationFields = {
  id: string
  case_id: string
  status: ChangeStatus
  termination_date: Text
  reason: TerminationReason | null
  review_note: Text
  submitted_at: Text
  approved_at: Text
  signed_on: Text
  generated_at: Text
  updated_at: string
}

export type AmendmentData = ChangeContext & { amendment: AmendmentFields }
export type TerminationData = ChangeContext & { termination: TerminationFields }

/** Motivos da RTCE, na ordem do documento (spec §3.8). */
export const TERMINATION_REASONS: { value: TerminationReason; label: string; tag: string }[] = [
  { value: 'clt_hired', label: 'Contratação do estagiário em regime CLT', tag: 'x_clt' },
  { value: 'company_initiative', label: 'Por iniciativa da empresa', tag: 'x_empresa' },
  { value: 'enrollment_irregular', label: 'Situação irregular de matrícula do estudante', tag: 'x_matricula' },
  { value: 'student_initiative', label: 'Por iniciativa do estudante', tag: 'x_estudante' },
]

const MODALIDADE: Record<Annex, string> = {
  A: 'NÃO OBRIGATÓRIO REMUNERADO',
  B: 'OBRIGATÓRIO REMUNERADO',
  C: 'OBRIGATÓRIO NÃO REMUNERADO',
}

const TAX_ID_PHRASE: Record<TaxIdType, string> = {
  cnpj: 'inscrita no CNPJ sob o nº',
  cpf: 'inscrita no CPF sob o nº',
  crea: 'registrada no CREA sob o nº',
}

const QUALIFICACAO: Record<TaxIdType, string> = {
  cnpj: 'pessoa jurídica de direito privado',
  cpf: 'pessoa física',
  crea: 'profissional liberal',
}

function taxId(type: TaxIdType, value: string) {
  if (type === 'cnpj') return formatCnpj(value)
  if (type === 'cpf') return formatCpf(value)
  return value.trim()
}

/** "24 de julho de 2026" */
export const longDate = (d: Date) => `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`

/** "a, b e c" */
export function joinList(items: string[]) {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}

const ordinalF = (n: number) => `${n}ª`

function common(d: ChangeContext, today: Date, doc: string) {
  const s = requireValue(d.student, 'o cadastro do aluno')
  const c = requireValue(d.company, 'a cópia da concedente no TCE')
  const course = officialCourseName(s.course)
  if (!course) {
    throw new Error(`O curso "${s.course ?? ''}" não tem nome oficial cadastrado no sistema — avise a coordenação de estágio.`)
  }
  const type = d.tce.company_tax_id_type
  return {
    s,
    c,
    data: {
      concedente_nome: requireValue(c.legal_name, 'o nome da concedente').trim(),
      concedente_documento: taxId(type, requireValue(c.tax_id_value, 'o documento da concedente')),
      concedente_documento_rotulo: TAX_ID_PHRASE[type],
      estagiario_nome: requireValue(s.full_name, 'o nome do aluno').trim(),
      estagiario_ra: s.ra,
      curso: course,
      tce_assinado_em: formatDocDate(requireValue(d.tce.signed_on, `a data de assinatura do TCE (${doc})`)),
      local_assinatura: d.institution.signature_place,
      data_extenso: longDate(today),
      unidade_coordenador_nome: d.institution.unit_coordinator_name,
    },
  }
}

export type ChangeDocument = { templateFile: string; fileName: string; data: Record<string, unknown> }

/** Termo Aditivo: cláusulas de apólice e de retificação só quando preenchidas (numeração contínua). */
export function buildAmendmentDocument(d: AmendmentData, today: Date): ChangeDocument {
  const a = d.amendment
  const { s, c, data } = common(d, today, 'termo aditivo')
  const type = d.tce.company_tax_id_type
  const hasInsurance = !!a.insurance_policy_number && !!a.insurance_company
  const stipend = a.corrected_stipend === null ? null : Number(a.corrected_stipend)
  const transport = a.corrected_transport_aid === null ? null : Number(a.corrected_transport_aid)
  const hasFix = stipend !== null

  let next = 3
  const clausula_apolice = hasInsurance ? ordinalF(next++) : ''
  const clausula_retificacao = hasFix ? ordinalF(next++) : ''
  const clausula_ratificacao = ordinalF(next++)
  const clausula_integracao = ordinalF(next++)

  const objeto = joinList([
    'a renovação do Termo de Compromisso de Estágio anteriormente firmado entre as partes',
    'a atualização do período de vigência',
    ...(hasInsurance ? ['a inclusão dos novos dados da apólice de seguro contra acidentes pessoais'] : []),
    ...(hasFix
      ? [
          transport !== null
            ? 'a retificação de erro material relativo aos valores da bolsa-auxílio e do auxílio-transporte'
            : 'a retificação de erro material relativo ao valor da bolsa-auxílio',
        ]
      : []),
  ])

  const money = (rotulo: string, v: number, sufixo: string) => ({ rotulo, valor: formatMoney(v), extenso: moneyToWords(v), sufixo })
  const valores =
    stipend === null
      ? []
      : transport === null
        ? [money('Bolsa-Auxílio', stipend, ' mensais.')]
        : [
            money('Bolsa-Auxílio', stipend, ' mensais;'),
            money('Auxílio-Transporte', transport, ' mensais;'),
            money('Total Mensal', stipend + transport, '.'),
          ]

  return {
    templateFile: 'tatce.docx',
    fileName: `TATCE-${a.sequence}-${s.ra}.docx`,
    data: {
      ...data,
      titulo: `${a.sequence}º TERMO ADITIVO AO TERMO DE COMPROMISSO DE ESTÁGIO SUPERVISIONADO ${MODALIDADE[d.tce.annex_type]}`,
      concedente_qualificacao: `${QUALIFICACAO[type]}, ${TAX_ID_PHRASE[type]}`,
      concedente_endereco: [
        requireValue(c.address, 'o endereço da concedente').trim(),
        c.address_district?.trim(),
        c.address_city && (c.address_state ? `${c.address_city.trim()}/${c.address_state}` : c.address_city.trim()),
        c.address_zip && `CEP ${c.address_zip}`,
      ]
        .filter(Boolean)
        .join(', '),
      representante_nome: requireValue(c.legal_rep_name, 'o nome do representante legal').trim(),
      representante_cpf: formatCpf(requireValue(c.legal_rep_cpf, 'o CPF do representante legal')),
      estagiario_cpf: formatCpf(requireValue(s.cpf, 'o CPF do aluno')),
      objeto,
      vigencia_inicio: formatDocDate(requireValue(a.new_start_date, 'o início da nova vigência')),
      vigencia_fim: formatDocDate(requireValue(a.new_end_date, 'o novo término da vigência')),
      tem_apolice: hasInsurance,
      apolice_numero: a.insurance_policy_number ?? '',
      seguradora: a.insurance_company ?? '',
      clausula_apolice,
      tem_retificacao: hasFix,
      retificacao_titulo:
        transport !== null ? 'DO VALOR DA BOLSA-AUXÍLIO E DO AUXÍLIO-TRANSPORTE' : 'DO VALOR DA BOLSA-AUXÍLIO',
      clausula_retificacao,
      valores,
      clausula_ratificacao,
      clausula_integracao,
    },
  }
}

/** Rescisão: motivo marcado com X na lista fixa do documento. */
export function buildTerminationDocument(d: TerminationData, today: Date): ChangeDocument {
  const t = d.termination
  const { s, data } = common(d, today, 'rescisão')
  const reason = requireValue(t.reason, 'o motivo da rescisão')
  return {
    templateFile: 'rtce.docx',
    fileName: `RTCE-${s.ra}.docx`,
    data: {
      ...data,
      rescisao_data: formatDocDate(requireValue(t.termination_date, 'a data da rescisão')),
      estagiario_rg: requireValue(s.rg, 'o RG do aluno').trim(),
      ...Object.fromEntries(TERMINATION_REASONS.map((r) => [r.tag, r.value === reason ? 'X' : ' '])),
    },
  }
}
