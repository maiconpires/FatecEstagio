import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { supabase } from '../../lib/supabaseClient.ts'
import {
  buildDeclarationDocument,
  buildFichaDocument,
  type BondType,
  type CancelReason,
  type EquivalenceData,
  type EquivalenceDecision,
  type EquivalenceKind,
  type EquivalenceRequest,
  type EquivalenceStatus,
} from './equivalenceDocument.ts'

/**
 * T050–T054: estágio por equivalência (spec §4 e §8, "Equivalência", 2026-11-29). As
 * regras são do banco (migração 20261129000000_equivalence); aqui só as mesmas mensagens.
 */
export const EQUIVALENCE_STATUS_LABEL: Record<EquivalenceStatus, string> = {
  draft: 'Rascunho',
  submitted: 'Em pré-análise',
  changes_requested: 'Correção solicitada',
  pre_approved: 'Prévia aprovada — aguardando a entrega na Secretaria',
  received: 'Documentos recebidos — em análise final',
  returned: 'Devolvido — corrigir e protocolar de novo',
  decided: 'Parecer dado — aguardando a ficha assinada',
  signed: 'Encerrado',
  cancelled: 'Encerrado sem parecer',
}

export const CANCEL_REASON_LABEL: Record<CancelReason, string> = {
  death: 'Falecimento do aluno',
  internship_withdrawal: 'Desistência do estágio',
  course_withdrawal: 'Desistência do curso',
  other: 'Outro motivo',
}

export const DECISION_LABEL: Record<EquivalenceDecision, string> = {
  full_equivalence: 'Equivalente integralmente',
  partial_equivalence: 'Equivalente parcialmente',
  not_equivalent: 'Não equivalente',
}

export const BOND_LABEL: Record<BondType, string> = {
  clt: 'Empregado com carteira assinada (CLT)',
  partner_owner: 'Sócio ou dono da empresa',
  mei: 'Microempreendedor individual (MEI)',
}

/** Quem assina a declaração e o que acompanha, por vínculo (spec §4.2 e observações da coordenação). */
export const BOND_GUIDE: Record<BondType, { signer: string; notes: string[] }> = {
  clt: {
    signer: 'o responsável pela empresa (ou pelo estágio)',
    notes: [
      'Declaração em papel com o logotipo da empresa, com carimbo do responsável, carimbo com o CNPJ e firma reconhecida.',
      'Cópia autenticada da carteira de trabalho. Se for a carteira digital (aplicativo), o PDF impresso precisa ser materializado em cartório de notas antes da autenticação.',
    ],
  },
  partner_owner: {
    signer: 'o responsável pela empresa',
    notes: [
      'Declaração em papel com o logotipo da empresa, com carimbo do responsável, carimbo com o CNPJ e firma reconhecida.',
      'Cópia do contrato social com o seu nome.',
    ],
  },
  mei: {
    signer: 'o contador do seu MEI',
    notes: [
      'Declaração feita pelo contador, em papel com o logotipo do escritório, descrevendo a empresa, o seu nome e as funções exercidas (ligadas ao curso), com carimbo, CRC e firma reconhecida.',
      'Certificado MEI (Receita Federal).',
      'Contrato com a empresa para a qual você presta serviço (não precisa ser autenticado).',
    ],
  },
}

export const EQ_KIND_LABEL: Record<EquivalenceKind, string> = {
  eq_declaration: 'Declaração de vínculo assinada (digitalizada)',
  eq_ctps: 'Cópia do registro na Carteira de Trabalho',
  eq_social_contract: 'Cópia do Contrato Social com o seu nome',
  eq_mei_registration: 'Certificado de MEI',
  eq_service_contract: 'Contrato de prestação de serviços com a empresa tomadora',
  eq_autonomous_registration: 'Registro de autônomo',
  eq_rpa_receipt: 'Recibo RPA com carga horária',
  eq_final_report: 'Relatório final com as atividades exercidas',
}

/**
 * Igual a equivalence_required_kinds: anexos exigidos na pré-análise, em cópia simples. A declaração não entra — o
 * sistema a gera e ela é entregue assinada no papel (spec §8, "Equivalência — duas análises").
 */
export const REQUIRED_KINDS: Record<BondType, EquivalenceKind[]> = {
  clt: ['eq_ctps'],
  partner_owner: ['eq_social_contract'],
  mei: ['eq_mei_registration', 'eq_service_contract'],
}

/** Tipos oferecidos no envio de anexos da equivalência (os exigidos e os opcionais). */
export const EQ_UPLOAD_KINDS: EquivalenceKind[] = [
  'eq_declaration', 'eq_ctps', 'eq_social_contract', 'eq_mei_registration', 'eq_service_contract',
  'eq_autonomous_registration', 'eq_rpa_receipt', 'eq_final_report',
]

/** RN-DVE-02: conferência manual do coordenador (informativa), por vínculo. */
export function verificationItems(bond: BondType | null): { key: string; label: string }[] {
  const common = [
    { key: 'papel_timbrado', label: 'Declaração em papel com o logotipo da empresa (ou do escritório do contador)' },
    { key: 'firma_reconhecida', label: 'Assinatura com firma reconhecida' },
    { key: 'carimbo_assinante', label: 'Carimbo de quem assinou' },
    { key: 'atividades_curso', label: 'Atividades relacionadas à parte específica do curso' },
  ]
  if (bond === 'clt') {
    return [...common, { key: 'carimbo_cnpj', label: 'Carimbo com o CNPJ da empresa' },
      { key: 'ctps_autenticada', label: 'Carteira de trabalho autenticada (a digital, materializada em cartório)' }]
  }
  if (bond === 'partner_owner') {
    return [...common, { key: 'carimbo_cnpj', label: 'Carimbo com o CNPJ da empresa' },
      { key: 'contrato_social_nome', label: 'Contrato social com o nome do aluno' }]
  }
  if (bond === 'mei') {
    return [...common, { key: 'carimbo_crc', label: 'Carimbo do contador com o CRC' },
      { key: 'certificado_mei', label: 'Certificado MEI da Receita Federal' },
      { key: 'contrato_tomadora', label: 'Contrato com a empresa tomadora do serviço' }]
  }
  return common
}

const REQUEST_SELECT =
  'id, case_id, bond_type, student_period, job_title, admission_date, period_start, period_end, activities, declarant_name, student_notes, status, decision, remaining_hours, decision_reason, verification, review_note, submitted_at, pre_approved_at, received_on, delivered_kinds, decided_at, signed_on, cancel_reason, cancel_note, generated_at, updated_at'

export function useEquivalence(caseId: string | undefined) {
  return useQuery({
    queryKey: ['equivalence', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!.from('equivalence_requests').select(REQUEST_SELECT).eq('case_id', caseId!).maybeSingle()
      if (error) throw error
      return data as unknown as EquivalenceRequest | null
    },
  })
}

export const isEditableEquivalence = (status: EquivalenceStatus | undefined) =>
  !status || status === 'draft' || status === 'changes_requested'

// ---------------------------------------------------------------- formulário
const text = z.string().trim()
const date = text.refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Data inválida')

export function equivalenceFormSchema(today: string) {
  return z
    .object({
      bond_type: z.union([z.literal(''), z.enum(['clt', 'partner_owner', 'mei'])]),
      student_period: text,
      job_title: text,
      admission_date: date,
      period_start: date,
      period_end: date,
      declarant_name: text,
      activities: z.array(z.object({ text })).max(20, 'No máximo 20 atividades'),
      student_notes: text.max(2000, 'No máximo 2000 caracteres'),
    })
    .superRefine((v, c) => {
      const issue = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message })
      if (v.admission_date && v.admission_date > today) issue('admission_date', 'A admissão não pode ser futura')
      if (v.period_end && v.period_end > today) issue('period_end', 'Não pode terminar depois de hoje')
      if (v.period_start && v.period_end && v.period_end < v.period_start) issue('period_end', 'Término antes do início')
      if (v.admission_date && v.period_start && v.admission_date > v.period_start) {
        issue('period_start', 'O período começa antes da admissão')
      }
    })
}

export type EquivalenceForm = z.infer<ReturnType<typeof equivalenceFormSchema>>

const emptyActivity = { text: '' }

export function toEquivalenceForm(r: EquivalenceRequest | null): EquivalenceForm {
  const acts = r?.activities.length ? r.activities.map((t) => ({ text: t })) : [{ ...emptyActivity }, { ...emptyActivity }]
  return {
    bond_type: r?.bond_type ?? '',
    student_period: r?.student_period ? String(r.student_period) : '',
    job_title: r?.job_title ?? '',
    admission_date: r?.admission_date ?? '',
    period_start: r?.period_start ?? '',
    period_end: r?.period_end ?? '',
    declarant_name: r?.declarant_name ?? '',
    activities: acts,
    student_notes: r?.student_notes ?? '',
  }
}

const nullIfEmpty = (v: string) => (v === '' ? null : v)

export function toEquivalenceRow(f: EquivalenceForm) {
  return {
    bond_type: (f.bond_type || null) as BondType | null,
    student_period: f.student_period ? Number(f.student_period) : null,
    job_title: nullIfEmpty(f.job_title),
    admission_date: nullIfEmpty(f.admission_date),
    period_start: nullIfEmpty(f.period_start),
    period_end: nullIfEmpty(f.period_end),
    declarant_name: nullIfEmpty(f.declarant_name),
    // Linha em branco não é gravada.
    activities: f.activities.map((a) => a.text.trim()).filter(Boolean),
    student_notes: nullIfEmpty(f.student_notes),
  }
}

/** Mesmos rótulos de equivalence_declaration_pending (sem os do cadastro, que só o banco vê). */
export function declarationMissing(f: EquivalenceForm): string[] {
  const m: string[] = []
  if (!f.bond_type) m.push('Tipo de vínculo')
  if (!f.job_title) m.push('Cargo ou função')
  if (!f.admission_date) m.push('Data de admissão (ou de início do vínculo)')
  if (!f.period_start || !f.period_end) m.push('Período das atividades (início e fim)')
  if (!f.declarant_name) m.push('Nome de quem assina a declaração')
  if (toEquivalenceRow(f).activities.length < 2) m.push('Ao menos 2 atividades')
  return m
}

/** O que falta para enviar: a declaração, o semestre e os anexos exigidos pelo vínculo. */
export function equivalenceMissing(f: EquivalenceForm, attached: string[]): string[] {
  const m = declarationMissing(f)
  if (!f.student_period) m.push('Semestre ou ano que você está cursando')
  if (f.bond_type) {
    for (const k of REQUIRED_KINDS[f.bond_type]) if (!attached.includes(k)) m.push(`Anexo: ${EQ_KIND_LABEL[k]}`)
  }
  return m
}

export async function saveEquivalence(caseId: string, existing: EquivalenceRequest | null, f: EquivalenceForm) {
  const row = toEquivalenceRow(f)
  const { error } = existing
    ? await supabase!.from('equivalence_requests').update(row).eq('id', existing.id)
    : await supabase!.from('equivalence_requests').insert({ ...row, case_id: caseId })
  if (error) throw error
}

// ---------------------------------------------------------------- fluxo
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw error
  return data
}

export const fetchEquivalenceData = async (caseId: string) =>
  (await rpc('equivalence_document_data', { p_case: caseId })) as EquivalenceData
export const submitEquivalence = (caseId: string) => rpc('submit_equivalence', { p_case: caseId })

export const reviewEquivalence = (
  caseId: string,
  decision: EquivalenceDecision | 'pre_approve' | 'return_documents' | 'request_changes',
  opts: { remainingHours?: number | null; reason?: string | null; verification?: Record<string, boolean> | null } = {},
) =>
  rpc('review_equivalence', {
    p_case: caseId,
    p_decision: decision,
    p_remaining_hours: opts.remainingHours ?? null,
    p_reason: opts.reason ?? null,
    p_verification: opts.verification ?? null,
  })

/** RN-DVE-02: grava um item da conferência assim que é marcado; devolve o checklist gravado. */
export const setEquivalenceVerification = async (caseId: string, key: string, checked: boolean) =>
  (await rpc('set_equivalence_verification', { p_case: caseId, p_key: key, p_checked: checked })) as Record<string, boolean>

/** Itens da ficha entregues no papel: grava a cada marcação; devolve a lista gravada. */
export const setEquivalenceDelivered = async (caseId: string, kind: EquivalenceKind, checked: boolean) =>
  (await rpc('set_equivalence_delivered', { p_case: caseId, p_kind: kind, p_checked: checked })) as EquivalenceKind[]

/** O coordenador sinaliza que pegou na Secretaria os documentos protocolados. */
export const registerEquivalenceReceived = (caseId: string, receivedOn: string) =>
  rpc('register_equivalence_received', { p_case: caseId, p_received_on: receivedOn })

export const registerEquivalenceSigned = (caseId: string, signedOn: string) =>
  rpc('register_equivalence_signed', { p_case: caseId, p_signed_on: signedOn })

/** Encerra o processo sem parecer (falecimento, desistência do estágio ou do curso, outro motivo descrito). */
export const cancelEquivalence = (caseId: string, reason: CancelReason, note: string) =>
  rpc('cancel_equivalence', { p_case: caseId, p_reason: reason, p_note: note.trim() || null })

async function render(doc: { templateFile: string; data: Record<string, unknown> }) {
  const { fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  return toDocxBlob(fillTemplate(await loadTemplate(doc.templateFile), doc.data))
}

export const buildFichaBlob = (d: EquivalenceData) => render(buildFichaDocument(d, new Date()))
export const buildDeclarationBlob = (d: EquivalenceData) => render(buildDeclarationDocument(d))

/** Declaração para a empresa assinar: disponível com os dados dela completos, antes do envio. */
export async function downloadDeclaration(caseId: string) {
  const { downloadBlob } = await import('../../lib/docgen/render.ts')
  const data = await fetchEquivalenceData(caseId)
  if (data.declaration_pending.length > 0) {
    throw new Error(`Falta para gerar a declaração: ${data.declaration_pending.join('; ')}.`)
  }
  const doc = buildDeclarationDocument(data)
  downloadBlob(await render(doc), doc.fileName)
}

/** Ficha com a decisão: só depois da decisão do coordenador. */
export async function downloadFicha(caseId: string) {
  const { downloadBlob } = await import('../../lib/docgen/render.ts')
  const doc = buildFichaDocument((await rpc('generate_equivalence', { p_case: caseId })) as EquivalenceData, new Date())
  downloadBlob(await render(doc), doc.fileName)
}
