import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { supabase } from '../../lib/supabaseClient.ts'
import type { Annex, CaseStatus, Modality, TaxIdType } from './annex.ts'

export type CaseSummary = {
  id: string
  modality: Modality
  is_mandatory: boolean | null
  is_paid: boolean | null
  status: CaseStatus
  is_pcd_exception: boolean
  /** Semestre (ou ano, em curso anual) informado na abertura; decide a obrigatoriedade. */
  student_period: number | null
  created_at: string
  /** Parecer final do coordenador ao encerrar (RN-AVAL-01). */
  final_result: 'approved' | 'rejected' | 'cancelled' | null
  final_reason: string | null
  /** RN-PAE-01: início válido para a carga horária (PAE aprovado + TCE assinado). */
  valid_start_date: string | null
  /** RN-TATCE-03: término em vigor depois de aditivo assinado (null: vale o do TCE). */
  current_end_date: string | null
  /** TCE do processo, quando já existe (gravado pelo banco com o anexo derivado). */
  tce: { annex_type: Annex; company_tax_id_type: TaxIdType; status: string } | null
  pae: { status: string } | null
  /** Pedido de equivalência (só na modalidade equivalência). */
  equivalence: {
    status: import('../equivalence/equivalenceDocument.ts').EquivalenceStatus
    decision: import('../equivalence/equivalenceDocument.ts').EquivalenceDecision | null
    remaining_hours: number | null
  } | null
}

const CASE_SELECT =
  'id, modality, is_mandatory, is_paid, status, is_pcd_exception, student_period, created_at, valid_start_date, current_end_date, final_result, final_reason, tce_documents(annex_type, company_tax_id_type, status), pae_documents(status), equivalence_requests(status, decision, remaining_hours)'

type CaseRow = Omit<CaseSummary, 'tce' | 'pae' | 'equivalence'> & {
  tce_documents: CaseSummary['tce'][] | CaseSummary['tce']
  pae_documents: CaseSummary['pae'][] | CaseSummary['pae']
  equivalence_requests: CaseSummary['equivalence'][] | CaseSummary['equivalence']
}

// 1:1 (case_id unique): o PostgREST pode devolver objeto ou lista.
const one = <T,>(v: T[] | T | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v)

const toSummary = ({ tce_documents, pae_documents, equivalence_requests, ...c }: CaseRow): CaseSummary => ({
  ...c,
  tce: one(tce_documents),
  pae: one(pae_documents),
  equivalence: one(equivalence_requests ?? null),
})

/** Processos do aluno logado (a RLS só devolve os dele). */
export function useMyCases() {
  return useQuery({
    queryKey: ['my-cases'],
    enabled: !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('internship_cases')
        .select(CASE_SELECT)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data as unknown as CaseRow[]).map(toSummary)
    },
  })
}

export function useCase(id: string | undefined) {
  return useQuery({
    queryKey: ['case', id],
    enabled: !!id && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!.from('internship_cases').select(CASE_SELECT).eq('id', id!).maybeSingle()
      if (error) throw error
      return data ? toSummary(data as unknown as CaseRow) : null
    },
  })
}

// ---------------------------------------------------------------- regra do curso
export type CourseRule = { period_kind: 'semester' | 'year'; period_count: number; mandatory_from: number }

/** Curso sem linha em course_settings: semestral, 6 semestres, obrigatório a partir do 4º (igual ao banco). */
export const DEFAULT_COURSE_RULE: CourseRule = { period_kind: 'semester', period_count: 6, mandatory_from: 4 }

/** Regra de períodos do curso do aluno (course_settings; ADS AMS é anual). */
export function useCourseRule(course: string | null | undefined) {
  return useQuery({
    queryKey: ['course-rule', course],
    enabled: !!supabase && course !== undefined,
    queryFn: async (): Promise<CourseRule> => {
      if (!course) return DEFAULT_COURSE_RULE
      const { data, error } = await supabase!
        .from('course_settings')
        .select('period_kind, period_count, mandatory_from')
        .eq('course', course)
        .maybeSingle()
      if (error) throw error
      return (data as CourseRule | null) ?? DEFAULT_COURSE_RULE
    },
  })
}

/** "4º semestre" / "2º ano" */
export const periodLabel = (n: number, kind: CourseRule['period_kind']) => `${n}º ${kind === 'year' ? 'ano' : 'semestre'}`

/** Obrigatoriedade derivada do período (trigger internship_cases_derive). */
export const isMandatoryFor = (period: number, rule: CourseRule) => period >= rule.mandatory_from

// ---------------------------------------------------------------- abertura do processo
const yesNo = z.enum(['yes', 'no'])

/**
 * RF-01/RF-02. Espelha internship_cases_derive e os CHECKs: convencional exige o período
 * (que decide a obrigatoriedade) e a remuneração; não obrigatório é sempre remunerado;
 * exceção PCD exige justificativa.
 */
export function newCaseSchema(rule: CourseRule) {
  return z
    .object({
      modality: z.enum(['conventional', 'equivalence'], { message: 'Escolha a modalidade.' }),
      period: z.string(),
      paid: yesNo.optional(),
      pcd: z.boolean(),
      pcdJustification: z.string().trim(),
    })
    .superRefine((v, ctx) => {
      if (v.modality !== 'conventional') return
      const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
      const n = Number(v.period)
      if (!v.period || !Number.isInteger(n) || n < 1 || n > rule.period_count) {
        issue('period', `Informe o ${rule.period_kind === 'year' ? 'ano' : 'semestre'} que você está cursando.`)
      } else if (!isMandatoryFor(n, rule) && v.paid === 'no') {
        issue('paid', 'Estágio não obrigatório precisa ser remunerado: não há modelo oficial sem bolsa.')
      }
      if (!v.paid) issue('paid', 'Informe se o estágio é remunerado.')
      if (v.pcd && !v.pcdJustification) issue('pcdJustification', 'Descreva a justificativa da exceção.')
    })
}

export type NewCaseForm = z.infer<ReturnType<typeof newCaseSchema>>

export type CaseInsert = {
  modality: Modality
  student_period: number | null
  is_paid: boolean | null
  is_pcd_exception: boolean
  pcd_justification: string | null
}

/** Respostas do formulário → colunas de internship_cases (a obrigatoriedade é do banco). */
export function toCaseRow(f: Pick<NewCaseForm, 'modality' | 'period' | 'paid' | 'pcd' | 'pcdJustification'>): CaseInsert {
  if (f.modality === 'equivalence') {
    return { modality: f.modality, student_period: null, is_paid: null, is_pcd_exception: false, pcd_justification: null }
  }
  return {
    modality: f.modality,
    student_period: f.period ? Number(f.period) : null,
    is_paid: f.paid === undefined ? null : f.paid === 'yes',
    is_pcd_exception: f.pcd,
    pcd_justification: f.pcd ? f.pcdJustification : null,
  }
}

export async function createCase(f: NewCaseForm): Promise<string> {
  const { data, error } = await supabase!.from('internship_cases').insert(toCaseRow(f)).select('id').single()
  if (error) throw error
  return data.id as string
}
