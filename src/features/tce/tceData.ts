import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { supabase } from '../../lib/supabaseClient.ts'
import { formatMoney, isValidCep, isValidCnpj, isValidCpf, parseMoney } from '../../lib/br.ts'
import { tceTemplateFile, type Annex, type TaxIdType } from '../cases/annex.ts'
import { buildTceDocument, type GeneratedTce } from './tceDocument.ts'

const COMPANY_COLS = [
  'legal_name', 'tax_id_type', 'tax_id_value', 'address', 'address_district', 'address_zip', 'address_city',
  'address_state', 'phone', 'email', 'website', 'legal_rep_name', 'legal_rep_role', 'legal_rep_cpf',
] as const
const TCE_COLS = [
  'work_start', 'work_end', 'break_start', 'break_end', 'last_weekday', 'weekly_hours', 'monthly_stipend',
  'insurance_policy_number', 'insurance_company', 'start_date', 'end_date',
] as const
const TIME_COLS = new Set<string>(['work_start', 'work_end', 'break_start', 'break_end'])

/** Fluxo do TCE (spec §8, 2026-11-27; migração 20261127010000_tce_review_flow). */
export type TceStatus = 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'signed'

export const TCE_STATUS_LABEL: Record<TceStatus, string> = {
  draft: 'Rascunho',
  submitted: 'Em análise',
  changes_requested: 'Correção solicitada',
  approved: 'Aprovado para impressão',
  signed: 'Assinado',
}

/** "2027-02-01" ou timestamp → "01/02/2027" (data pura sem cair no dia anterior pelo fuso). */
export const fmtDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR')

/** Só nesses estados o aluno edita (o banco recusa nos demais). */
export const isEditableTce = (status: TceStatus | undefined) => !status || status === 'draft' || status === 'changes_requested'

export type TceRecord = {
  id: string
  case_id: string
  annex_type: Annex
  company_tax_id_type: TaxIdType
  status: TceStatus
  /** Motivo da última correção pedida pelo coordenador. */
  review_note: string | null
  submitted_at: string | null
  approved_at: string | null
  /** Data da assinatura, registrada pelo coordenador. */
  signed_on: string | null
  /** 1ª impressão do documento aprovado. */
  generated_at: string | null
  updated_at: string
  company: { id: string } & Record<(typeof COMPANY_COLS)[number], string | null>
} & Record<Exclude<(typeof TCE_COLS)[number], 'weekly_hours' | 'monthly_stipend'>, string | null> & {
  weekly_hours: number | null
  monthly_stipend: number | null
}

/** TCE do processo + concedente (null se ainda não foi criado). */
export function useTce(caseId: string | undefined) {
  return useQuery({
    queryKey: ['tce', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('tce_documents')
        .select(`id, case_id, annex_type, company_tax_id_type, status, review_note, submitted_at, approved_at, signed_on, generated_at, updated_at, ${TCE_COLS.join(', ')}, company:companies(id, ${COMPANY_COLS.join(', ')})`)
        .eq('case_id', caseId!)
        .maybeSingle()
      if (error) throw error
      return data as unknown as TceRecord | null
    },
  })
}

// ---------------------------------------------------------------- formulário
const text = z.string().trim()
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const optionalTime = text.refine((v) => v === '' || HHMM.test(v), 'Hora no formato 08:00')
const optionalDate = text.refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Data inválida')

/**
 * Formato dos campos (rascunho pode ficar incompleto). O que falta para gerar o
 * documento é conferido à parte, em missingForGeneration (constitution §7).
 */
export const tceFormSchema = z
  .object({
    legal_name: text.min(1, 'Informe o nome da concedente.'),
    tax_id_type: z.enum(['cnpj', 'cpf', 'crea']),
    tax_id_value: text,
    address: text,
    address_district: text,
    address_zip: text.refine((v) => v === '' || isValidCep(v), 'CEP no formato 00000-000'),
    address_city: text,
    address_state: text.refine((v) => v === '' || /^[A-Z]{2}$/.test(v), 'UF com 2 letras'),
    phone: text,
    email: text.refine((v) => v === '' || z.email().safeParse(v).success, 'E-mail inválido'),
    website: text,
    legal_rep_name: text,
    legal_rep_role: text,
    legal_rep_cpf: text.refine((v) => v === '' || isValidCpf(v), 'CPF inválido'),
    work_start: optionalTime,
    work_end: optionalTime,
    break_start: optionalTime,
    break_end: optionalTime,
    last_weekday: z.enum(['', 'fri', 'sat']),
    weekly_hours: text.refine((v) => v === '' || (/^\d{1,2}$/.test(v) && +v > 0 && +v <= 30), 'Até 30 horas semanais (Lei 11.788, art. 10)'),
    monthly_stipend: text.refine((v) => v === '' || parseMoney(v) !== null, 'Valor no formato 1.200,00'),
    insurance_policy_number: text,
    insurance_company: text,
    start_date: optionalDate,
    end_date: optionalDate,
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (v.tax_id_value) {
      if (v.tax_id_type === 'cnpj' && !isValidCnpj(v.tax_id_value)) issue('tax_id_value', 'CNPJ inválido')
      if (v.tax_id_type === 'cpf' && !isValidCpf(v.tax_id_value)) issue('tax_id_value', 'CPF inválido')
    }
    // Só confere horas semanais × horário quando o horário em si está coerente.
    let timesOk = true
    const timeIssue = (path: string, message: string) => {
      issue(path, message)
      timesOk = false
    }
    if (v.work_start && v.work_end && v.work_end <= v.work_start) timeIssue('work_end', 'Saída deve ser depois da entrada')
    if (v.break_start && v.break_end && v.break_end <= v.break_start) timeIssue('break_end', 'Fim do intervalo deve ser depois do início')
    if (v.break_start && v.work_start && v.break_start < v.work_start) timeIssue('break_start', 'Intervalo fora do horário')
    if (v.break_end && v.work_end && v.break_end > v.work_end) timeIssue('break_end', 'Intervalo fora do horário')
    const daily = dailyMinutes(v)
    if (daily !== null && daily > 6 * 60) timeIssue('work_end', 'Jornada acima de 6 horas diárias (Lei 11.788, art. 10)')
    // Espelha a constraint tce_documents_weekly_vs_daily: o TCE impresso diz "das X às Y,
    // de 2ª a …, perfazendo N horas semanais", então N não pode passar do horário.
    const weekly = weeklyFromSchedule(v)
    const weeklyOk = /^\d{1,2}$/.test(v.weekly_hours) && +v.weekly_hours > 0 && +v.weekly_hours <= 30
    if (timesOk && weeklyOk && weekly !== null && Number(v.weekly_hours) * 60 > weekly) {
      issue(
        'weekly_hours',
        `Acima do horário informado: ${formatMinutes(daily!)} por dia × ${workdays(v.last_weekday)} dias = ${formatMinutes(weekly)} por semana`,
      )
    }
    if (v.start_date && v.end_date && v.end_date <= v.start_date) issue('end_date', 'Término deve ser depois do início')
  })

export type TceForm = z.infer<typeof tceFormSchema>

const minutes = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5)

/** 360 → "6h00" */
export const formatMinutes = (m: number) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`

/** Dias da jornada: de 2ª a 6ª = 5, de 2ª a sábado = 6. */
export const workdays = (last: TceForm['last_weekday']) => (last === 'sat' ? 6 : 5)

/** Minutos por semana que o horário informado soma, ou null se faltar horário ou dias. */
export function weeklyFromSchedule(v: Pick<TceForm, 'work_start' | 'work_end' | 'break_start' | 'break_end' | 'last_weekday'>) {
  const daily = dailyMinutes(v)
  return daily === null || !v.last_weekday ? null : daily * workdays(v.last_weekday)
}

/**
 * Aviso não bloqueante: horas semanais menores do que o horário soma. O documento sai,
 * mas o texto "das X às Y, de 2ª a …, perfazendo N horas" não fecha a conta.
 */
export function weeklyHoursNote(v: TceForm): string | null {
  const weekly = weeklyFromSchedule(v)
  if (weekly === null || !/^\d{1,2}$/.test(v.weekly_hours) || Number(v.weekly_hours) * 60 >= weekly) return null
  return `O horário informado soma ${formatMinutes(weekly)} por semana, mais do que as ${v.weekly_hours} horas semanais informadas. Confira se as horas semanais estão certas.`
}

/** Minutos de atividade por dia (sem o intervalo), ou null se faltar horário. */
export function dailyMinutes(v: Pick<TceForm, 'work_start' | 'work_end' | 'break_start' | 'break_end'>): number | null {
  if (!HHMM.test(v.work_start) || !HHMM.test(v.work_end)) return null
  const pause = HHMM.test(v.break_start) && HHMM.test(v.break_end) ? minutes(v.break_end) - minutes(v.break_start) : 0
  return minutes(v.work_end) - minutes(v.work_start) - pause
}

export const emptyTceForm: TceForm = {
  legal_name: '', tax_id_type: 'cnpj', tax_id_value: '', address: '', address_district: '', address_zip: '',
  address_city: '', address_state: '', phone: '', email: '', website: '', legal_rep_name: '', legal_rep_role: '',
  legal_rep_cpf: '', work_start: '', work_end: '', break_start: '', break_end: '', last_weekday: '',
  weekly_hours: '', monthly_stipend: '', insurance_policy_number: '', insurance_company: '', start_date: '',
  end_date: '',
}

/** Registro do banco → valores do formulário. */
export function toForm(t: TceRecord): TceForm {
  const s = (v: string | null | undefined) => v ?? ''
  const form = { ...emptyTceForm }
  for (const k of COMPANY_COLS) (form as Record<string, string>)[k] = s(t.company[k])
  for (const k of TCE_COLS) {
    if (k === 'weekly_hours') form.weekly_hours = t.weekly_hours === null ? '' : String(t.weekly_hours)
    else if (k === 'monthly_stipend') form.monthly_stipend = t.monthly_stipend === null ? '' : formatMoney(t.monthly_stipend)
    // O Postgres devolve time como "08:00:00": o formulário usa "08:00".
    else (form as Record<string, string>)[k] = TIME_COLS.has(k) ? s(t[k]).slice(0, 5) : s(t[k])
  }
  return form
}

const nullIfEmpty = (v: string) => (v === '' ? null : v)

export type CompanyRow = Record<(typeof COMPANY_COLS)[number], string | null>

export function toCompanyRow(f: TceForm): CompanyRow {
  return Object.fromEntries(
    COMPANY_COLS.map((k) => [k, k === 'tax_id_type' ? f.tax_id_type : nullIfEmpty(f[k])]),
  ) as CompanyRow
}

export function toTceRow(f: TceForm, annex: Annex | null) {
  return {
    work_start: nullIfEmpty(f.work_start),
    work_end: nullIfEmpty(f.work_end),
    break_start: nullIfEmpty(f.break_start),
    break_end: nullIfEmpty(f.break_end),
    last_weekday: nullIfEmpty(f.last_weekday),
    weekly_hours: f.weekly_hours === '' ? null : Number(f.weekly_hours),
    // Anexo C não tem bolsa (o banco recusa): nunca envia valor.
    monthly_stipend: annex === 'C' || f.monthly_stipend === '' ? null : parseMoney(f.monthly_stipend),
    insurance_policy_number: nullIfEmpty(f.insurance_policy_number),
    insurance_company: nullIfEmpty(f.insurance_company),
    start_date: nullIfEmpty(f.start_date),
    end_date: nullIfEmpty(f.end_date),
  }
}

/** Grava concedente e TCE (cria na primeira vez). O anexo é decidido pelo banco. */
export async function saveTce(caseId: string, existing: TceRecord | null, f: TceForm, annex: Annex | null) {
  const company = toCompanyRow(f)
  let companyId = existing?.company.id
  if (companyId) {
    const { error } = await supabase!.from('companies').update(company).eq('id', companyId)
    if (error) throw error
  } else {
    const { data, error } = await supabase!.from('companies').insert(company).select('id').single()
    if (error) throw error
    companyId = data.id as string
  }
  const tce = { ...toTceRow(f, annex), company_id: companyId }
  const { error } = existing
    ? await supabase!.from('tce_documents').update(tce).eq('id', existing.id)
    : await supabase!.from('tce_documents').insert({ ...tce, case_id: caseId })
  if (error) throw error
}

// ---------------------------------------------------------------- completude
const REQUIRED: [keyof TceForm, string][] = [
  ['legal_name', 'Nome da concedente'],
  ['tax_id_value', 'Número do documento da concedente'],
  ['address', 'Endereço da concedente'],
  ['address_district', 'Bairro da concedente'],
  ['address_zip', 'CEP da concedente'],
  ['address_city', 'Cidade da concedente'],
  ['address_state', 'UF da concedente'],
  ['legal_rep_name', 'Nome do representante legal'],
  ['legal_rep_role', 'Cargo do representante legal'],
  ['legal_rep_cpf', 'CPF do representante legal'],
  ['work_start', 'Horário de entrada'],
  ['work_end', 'Horário de saída'],
  ['break_start', 'Início do intervalo'],
  ['break_end', 'Fim do intervalo'],
  ['last_weekday', 'Dias da semana'],
  ['weekly_hours', 'Horas semanais'],
  ['start_date', 'Início da vigência'],
  ['end_date', 'Fim da vigência'],
  ['insurance_policy_number', 'Número da apólice de seguro'],
  ['insurance_company', 'Seguradora'],
]

/** Data de hoje (AAAA-MM-DD) no fuso de Mococa, a mesma que a rpc generate_tce usa. */
export const todayIso = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now)

/**
 * O que impede gerar além de campo vazio (a rpc confere de novo). Vigência começando
 * antes de hoje seria retroativa: o estágio não começa antes da assinatura do TCE,
 * que sai com a data de hoje (constitution §4).
 */
export function generationBlockers(f: TceForm, today: string): string[] {
  const out: string[] = []
  if (f.start_date && f.start_date < today) {
    out.push('O início da vigência já passou: o estágio só pode começar depois da assinatura do TCE. Ajuste a vigência.')
  }
  return out
}

/** Campos do TCE que faltam para gerar o documento (constitution §7, RN-SEG-01). */
export function missingForGeneration(f: TceForm, annex: Annex | null): string[] {
  const missing = REQUIRED.filter(([k]) => !f[k]).map(([, label]) => label)
  if (annex !== 'C' && !f.monthly_stipend) missing.push('Valor da bolsa-estágio')
  return missing
}

// ---------------------------------------------------------------- fluxo (T014/T016)
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw error
  return data
}

export type TceDocumentData = GeneratedTce & { pending: string[] }

/**
 * Dados do espelho, sem efeito colateral: em rascunho/correção, os atuais (com as
 * pendências); nos demais estados, a cópia enviada/aprovada.
 */
export const fetchTceDocumentData = async (caseId: string) =>
  (await rpc('tce_document_data', { p_case: caseId })) as TceDocumentData

/** Aluno envia para análise (o banco confere pendências e vigência e copia os dados). */
export const submitTce = (caseId: string) => rpc('submit_tce', { p_case: caseId })

/** Coordenador: aprovar ou pedir correção (motivo obrigatório). */
export const reviewTce = (caseId: string, decision: 'approve' | 'request_changes', reason?: string) =>
  rpc('review_tce', { p_case: caseId, p_decision: decision, p_reason: reason ?? null })

/** Coordenador registra a entrega do TCE assinado (processo vai a "Arquivado temporariamente"). */
export const registerTceSigned = (caseId: string, signedOn: string) =>
  rpc('register_tce_signed', { p_case: caseId, p_signed_on: signedOn })

/** Preenche o template com os dados devolvidos pela rpc (docxtemplater sob demanda). */
export async function buildTceBlob(data: GeneratedTce, today = new Date()) {
  const doc = buildTceDocument(data, today)
  const { fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  return { blob: toDocxBlob(fillTemplate(await loadTemplate(doc.templateFile), doc.data)), fileName: doc.fileName }
}

/** Baixa o .docx do TCE aprovado (a rpc recusa antes da aprovação). */
export async function downloadTce(caseId: string, current: Pick<TceRecord, 'annex_type' | 'company_tax_id_type'>) {
  const expected = tceTemplateFile(current.annex_type, current.company_tax_id_type)
  if (!expected) throw new Error('Não há modelo oficial de TCE para esta combinação — procure a coordenação de estágio.')
  // Template baixado antes da rpc, para não registrar a impressão se ele falhar.
  const { downloadBlob, fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  const template = await loadTemplate(expected)
  const data = (await rpc('generate_tce', { p_case: caseId })) as GeneratedTce
  const doc = buildTceDocument(data, new Date())
  const content = doc.templateFile === expected ? template : await loadTemplate(doc.templateFile)
  downloadBlob(toDocxBlob(fillTemplate(content, doc.data)), doc.fileName)
}

export type ReviewEvent = {
  id: string
  from_status: string | null
  to_status: string
  reason: string | null
  created_at: string
  subject_table: 'tce_documents' | 'internship_cases'
}

/** Histórico do processo (RF-12), mais recente primeiro. */
export function useReviewEvents(caseId: string | undefined) {
  return useQuery({
    queryKey: ['review-events', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('review_events')
        .select('id, from_status, to_status, reason, created_at, subject_table')
        .eq('case_id', caseId!)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data as ReviewEvent[]
    },
  })
}
