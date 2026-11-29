/**
 * T051–T053: dados da rpc equivalence_document_data / generate_equivalence → tags dos
 * templates `equivalencia-ficha.docx` e `equivalencia-declaracao.docx`
 * (templates/README.md). Dados do aluno da cópia enviada (RN-IMP-08).
 */
import { MONTHS, formatDocDate, officialCourseName, requireValue } from '../tce/tceDocument.ts'

export type BondType = 'clt' | 'partner_owner' | 'mei'
export type EquivalenceStatus =
  | 'draft'
  | 'submitted'
  | 'changes_requested'
  | 'pre_approved'
  | 'received'
  | 'returned'
  | 'decided'
  | 'signed'
  | 'cancelled'
export type EquivalenceDecision = 'full_equivalence' | 'partial_equivalence' | 'not_equivalent'
/** Encerramento sem parecer (migração 20261130020000_equivalence_cancel). */
export type CancelReason = 'death' | 'internship_withdrawal' | 'course_withdrawal' | 'other'

export type EquivalenceKind =
  | 'eq_declaration'
  | 'eq_ctps'
  | 'eq_social_contract'
  | 'eq_mei_registration'
  | 'eq_service_contract'
  | 'eq_autonomous_registration'
  | 'eq_rpa_receipt'
  | 'eq_final_report'

export type EquivalenceRequest = {
  id: string
  case_id: string
  bond_type: BondType | null
  student_period: number | null
  job_title: string | null
  admission_date: string | null
  period_start: string | null
  period_end: string | null
  activities: string[]
  declarant_name: string | null
  student_notes: string | null
  status: EquivalenceStatus
  decision: EquivalenceDecision | null
  remaining_hours: number | null
  decision_reason: string | null
  verification: Record<string, boolean>
  review_note: string | null
  submitted_at: string | null
  pre_approved_at: string | null
  received_on: string | null
  /** Itens da ficha entregues no papel, marcados pelo coordenador no recebimento (null antes dele). */
  delivered_kinds: EquivalenceKind[] | null
  decided_at: string | null
  signed_on: string | null
  cancel_reason: CancelReason | null
  cancel_note: string | null
  generated_at: string | null
  updated_at: string
}

export type EquivalenceData = {
  status: EquivalenceStatus
  student: { ra: string; full_name: string; rg: string | null; course: string | null } | null
  period_kind: 'semester' | 'year'
  request: EquivalenceRequest
  attached_kinds: EquivalenceKind[]
  required_kinds: EquivalenceKind[]
  signature_place: string
  declaration_pending: string[]
  pending: string[]
}

/** Os 8 itens da ficha oficial, na ordem do modelo, e o anexo que marca cada um. */
export const FICHA_ITEMS: { kind: EquivalenceKind; tag: string; label: string }[] = [
  { kind: 'eq_ctps', tag: 'x_ctps', label: 'Cópia do registro na Carteira de Trabalho' },
  { kind: 'eq_social_contract', tag: 'x_contrato_social', label: 'Cópia do Contrato Social da Empresa com o nome do aluno' },
  { kind: 'eq_declaration', tag: 'x_declaracao', label: 'Documento timbrado da empresa com a descrição das atividades (declaração de vínculo)' },
  { kind: 'eq_mei_registration', tag: 'x_mei', label: 'Registro de MEI — microempreendedor individual' },
  { kind: 'eq_service_contract', tag: 'x_contrato_servicos', label: 'Contrato de prestação de serviços' },
  { kind: 'eq_autonomous_registration', tag: 'x_autonomo', label: 'Registro de autônomo' },
  { kind: 'eq_rpa_receipt', tag: 'x_rpa', label: 'Recibo RPA com comprovação de carga horária' },
  { kind: 'eq_final_report', tag: 'x_relatorio_final', label: 'Relatório final, constando atividades exercidas' },
]

/** Como o aluno aparece na declaração ("é {vínculo} desta empresa"). */
const BOND_PHRASE: Record<BondType, string> = {
  clt: 'funcionário(a)',
  partner_owner: 'sócio(a)',
  // No MEI quem declara é o contador: "é microempreendedor(a) individual (MEI) cliente desta empresa".
  mei: 'microempreendedor(a) individual (MEI) cliente',
}

const SIGNER_ROLE: Record<BondType, string> = {
  clt: 'Responsável pelo estágio na empresa',
  partner_owner: 'Responsável pelo estágio na empresa',
  mei: 'Contador responsável (carimbo com CRC)',
}

export type EquivalenceDocument = { templateFile: string; fileName: string; data: Record<string, unknown> }

const X = (on: boolean) => (on ? 'X' : '  ')

function student(d: EquivalenceData) {
  const s = requireValue(d.student, 'o cadastro do aluno')
  return s
}

/** Ficha "Processo de Equivalência a Estágio Supervisionado", com a decisão marcada. */
export function buildFichaDocument(d: EquivalenceData, today: Date): EquivalenceDocument {
  const s = student(d)
  const r = d.request
  const course = officialCourseName(s.course)
  if (!course) throw new Error(`O curso "${s.course ?? ''}" não tem nome oficial cadastrado no sistema — avise a coordenação de estágio.`)
  const period = requireValue(r.student_period, 'o semestre ou ano')
  // Depois do recebimento, o X sai do que foi entregue no papel; antes, dos anexos enviados.
  const attached = new Set(r.delivered_kinds ?? d.attached_kinds)
  return {
    templateFile: 'equivalencia-ficha.docx',
    fileName: `Equivalencia-Ficha-${s.ra}.docx`,
    data: {
      estagiario_nome: requireValue(s.full_name, 'o nome do aluno').trim(),
      estagiario_ra: s.ra,
      curso: course,
      semestre: d.period_kind === 'year' ? `${period}º ano` : `${period}º`,
      ...Object.fromEntries(FICHA_ITEMS.map((i) => [i.tag, attached.has(i.kind) ? ' X ' : '   '])),
      observacoes: r.student_notes?.trim() || '—',
      local_assinatura: d.signature_place,
      data_dia: String(today.getDate()).padStart(2, '0'),
      data_mes: MONTHS[today.getMonth()],
      data_ano: String(today.getFullYear()),
      x_total: X(r.decision === 'full_equivalence'),
      x_parcial: X(r.decision === 'partial_equivalence'),
      x_nao: X(r.decision === 'not_equivalent'),
      horas_restantes: r.decision === 'partial_equivalence' && r.remaining_hours ? String(r.remaining_hours) : '___',
      motivo: r.decision === 'not_equivalent' ? (r.decision_reason ?? '') : '',
    },
  }
}

/** Declaração de vínculo para a empresa (ou o contador) imprimir, assinar e reconhecer firma. */
export function buildDeclarationDocument(d: EquivalenceData): EquivalenceDocument {
  const s = student(d)
  const r = d.request
  const bond = requireValue(r.bond_type, 'o tipo de vínculo')
  const activities = r.activities.map((a) => a.trim()).filter(Boolean)
  if (activities.length < 2) throw new Error('Informe ao menos 2 atividades para gerar a declaração.')
  return {
    templateFile: 'equivalencia-declaracao.docx',
    fileName: `Equivalencia-Declaracao-${s.ra}.docx`,
    data: {
      estagiario_nome: requireValue(s.full_name, 'o nome do aluno').trim(),
      estagiario_rg: requireValue(s.rg, 'o RG do aluno').trim(),
      vinculo: BOND_PHRASE[bond],
      admissao: formatDocDate(requireValue(r.admission_date, 'a data de admissão')),
      funcao: requireValue(r.job_title, 'o cargo ou função').trim(),
      periodo_inicio: formatDocDate(requireValue(r.period_start, 'o início do período')),
      periodo_fim: formatDocDate(requireValue(r.period_end, 'o fim do período')),
      atividades: activities.map((descricao, i) => ({ numero: String(i + 1).padStart(3, '0'), descricao })),
      // Data e carimbos ficam para quem assina.
      local_assinatura: d.signature_place,
      data_dia: '____',
      data_mes: '________________',
      data_ano: '______',
      assinante_nome: requireValue(r.declarant_name, 'o nome de quem assina').trim(),
      assinante_funcao: SIGNER_ROLE[bond],
      carimbo_assinante: ' ',
      carimbo_cnpj: ' ',
    },
  }
}
