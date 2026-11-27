import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabaseClient.ts'
import { formatDocDate, officialCourseName, requireValue as req } from '../tce/tceDocument.ts'
import type { FinalReportData } from './finalReportDocument.ts'

/**
 * T035: Avaliação de Desempenho do Estagiário. O supervisor preenche no papel; o
 * sistema gera o documento com identificação e Termo de Encerramento (dados do
 * relatório final aprovado) e o coordenador registra só o resultado da empresa.
 * O parecer final do estágio é do coordenador (RN-AVAL-01) e encerra o processo.
 */
export type CompanyResult = 'approved' | 'rejected'

export const COMPANY_RESULT_LABEL: Record<CompanyResult, string> = { approved: 'Aprovado', rejected: 'Reprovado' }

export type CompanyEvaluation = {
  company_result: CompanyResult
  evaluated_on: string
  note: string | null
  registered_at: string
}

export function useCompanyEvaluation(caseId: string | undefined) {
  return useQuery({
    queryKey: ['company-evaluation', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('performance_evaluations')
        .select('company_result, evaluated_on, note, registered_at')
        .eq('case_id', caseId!)
        .maybeSingle()
      if (error) throw error
      return data as CompanyEvaluation | null
    },
  })
}

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { error } = await supabase!.rpc(fn, args)
  if (error) throw error
}

export const registerCompanyEvaluation = (caseId: string, result: CompanyResult, evaluatedOn: string, note: string) =>
  rpc('register_company_evaluation', { p_case: caseId, p_result: result, p_evaluated_on: evaluatedOn, p_note: note || null })

export const closeInternship = (caseId: string, decision: CompanyResult, reason: string) =>
  rpc('close_internship', { p_case: caseId, p_decision: decision, p_reason: reason || null })

// ---------------------------------------------------------------- documento
/** Linhas em branco para o supervisor escrever à mão. */
const handLines = (n: number) => '\n'.repeat(n)

/** Tags de templates/avaliacao-desempenho.docx a partir do relatório final aprovado. */
export function buildEvaluationDocument(d: FinalReportData) {
  if (d.status !== 'approved') throw new Error('A avaliação é gerada depois do relatório final aprovado.')
  const s = req(d.student, 'o cadastro do aluno')
  const r = d.report
  const course = officialCourseName(s.course)
  if (!course) throw new Error(`O curso "${s.course ?? ''}" não tem nome oficial cadastrado no sistema.`)
  const period = req(r.student_period, 'o semestre ou ano')
  return {
    templateFile: 'avaliacao-desempenho.docx',
    fileName: `Avaliacao-Desempenho-${s.ra}.docx`,
    data: {
      estagiario_ra: s.ra,
      estagiario_nome: s.full_name.trim(),
      curso: course,
      semestre: d.period_kind === 'year' ? `${period}º ano` : `${period}º`,
      setor_estagio: req(d.department, 'o departamento (PAE)').trim(),
      supervisor_nome: req(d.supervisor_name, 'o supervisor (PAE)').trim(),
      espaco_comentarios: handLines(4),
      espaco_expectativas: handLines(3),
      periodo_inicio: formatDocDate(d.valid_start_date),
      periodo_fim: formatDocDate(req(r.period_end, 'o término do estágio')),
      total_horas: String(req(r.total_hours, 'o total de horas')),
      concedente_nome: req(d.company_name, 'o nome da concedente').trim(),
    } as Record<string, string>,
  }
}

/** Baixa o documento para o supervisor preencher (dados do relatório final aprovado). */
export async function downloadEvaluation(finalReportId: string) {
  const { data, error } = await supabase!.rpc('final_report_document_data', { p_report: finalReportId })
  if (error) throw error
  const doc = buildEvaluationDocument(data as FinalReportData)
  const { downloadBlob, fillTemplate, loadTemplate, toDocxBlob } = await import('../../lib/docgen/render.ts')
  downloadBlob(toDocxBlob(fillTemplate(await loadTemplate(doc.templateFile), doc.data)), doc.fileName)
}
