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
  created_at: string
  /** RN-PAE-01: início válido para a carga horária (PAE aprovado + TCE assinado). */
  valid_start_date: string | null
  /** TCE do processo, quando já existe (gravado pelo banco com o anexo derivado). */
  tce: { annex_type: Annex; company_tax_id_type: TaxIdType; status: string } | null
  pae: { status: string } | null
}

const CASE_SELECT =
  'id, modality, is_mandatory, is_paid, status, is_pcd_exception, created_at, valid_start_date, tce_documents(annex_type, company_tax_id_type, status), pae_documents(status)'

type CaseRow = Omit<CaseSummary, 'tce' | 'pae'> & {
  tce_documents: CaseSummary['tce'][] | CaseSummary['tce']
  pae_documents: CaseSummary['pae'][] | CaseSummary['pae']
}

// 1:1 (case_id unique): o PostgREST pode devolver objeto ou lista.
const one = <T,>(v: T[] | T | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v)

const toSummary = ({ tce_documents, pae_documents, ...c }: CaseRow): CaseSummary => ({
  ...c,
  tce: one(tce_documents),
  pae: one(pae_documents),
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

const yesNo = z.enum(['yes', 'no'])

/**
 * RF-01/RF-02. Espelha os CHECKs de internship_cases: convencional exige as duas
 * respostas; "não obrigatório" é sempre remunerado; exceção PCD exige justificativa.
 */
export const newCaseSchema = z
  .object({
    modality: z.enum(['conventional', 'equivalence'], { message: 'Escolha a modalidade.' }),
    mandatory: yesNo.optional(),
    paid: yesNo.optional(),
    pcd: z.boolean(),
    pcdJustification: z.string().trim(),
  })
  .superRefine((v, ctx) => {
    if (v.modality !== 'conventional') return
    if (!v.mandatory) ctx.addIssue({ code: 'custom', path: ['mandatory'], message: 'Informe se o estágio é obrigatório.' })
    if (v.mandatory === 'yes' && !v.paid) {
      ctx.addIssue({ code: 'custom', path: ['paid'], message: 'Informe se o estágio é remunerado.' })
    }
    if (v.pcd && !v.pcdJustification) {
      ctx.addIssue({ code: 'custom', path: ['pcdJustification'], message: 'Descreva a justificativa da exceção.' })
    }
  })

export type NewCaseForm = z.infer<typeof newCaseSchema>

export type CaseInsert = {
  modality: Modality
  is_mandatory: boolean | null
  is_paid: boolean | null
  is_pcd_exception: boolean
  pcd_justification: string | null
}

/** Respostas do formulário → colunas de internship_cases. */
export function toCaseRow(f: Pick<NewCaseForm, 'modality' | 'mandatory' | 'paid' | 'pcd' | 'pcdJustification'>): CaseInsert {
  if (f.modality === 'equivalence') {
    return { modality: f.modality, is_mandatory: null, is_paid: null, is_pcd_exception: false, pcd_justification: null }
  }
  const isMandatory = f.mandatory === 'yes'
  return {
    modality: f.modality,
    is_mandatory: isMandatory,
    // Não obrigatório é sempre remunerado (não há modelo oficial sem bolsa).
    is_paid: isMandatory ? f.paid === 'yes' : true,
    is_pcd_exception: f.pcd,
    pcd_justification: f.pcd ? f.pcdJustification : null,
  }
}

export async function createCase(f: NewCaseForm): Promise<string> {
  const { data, error } = await supabase!.from('internship_cases').insert(toCaseRow(f)).select('id').single()
  if (error) throw error
  return data.id as string
}
