/**
 * T012 / RF-02 / RN-TCE-01/02: escolha automática do Anexo do TCE.
 *
 * Espelha a regra que o banco aplica (trigger tce_documents_derive, migração
 * 20261125010000): aqui serve só para mostrar ao aluno o que vai acontecer e para o
 * docgen escolher o template. Quem decide de verdade é o banco.
 */
export type Annex = 'A' | 'B' | 'C'
export type TaxIdType = 'cnpj' | 'cpf' | 'crea'

/** null = combinação incompleta ou inexistente (não obrigatório e não remunerado). */
export function annexFor(isMandatory: boolean | null, isPaid: boolean | null): Annex | null {
  if (isMandatory === null || isPaid === null) return null
  if (isMandatory) return isPaid ? 'B' : 'C'
  return isPaid ? 'A' : null
}

export const ANNEX_LABEL: Record<Annex, string> = {
  A: 'Anexo A — Termo de Compromisso de Estágio Não Obrigatório Remunerado',
  B: 'Anexo B — Termo de Compromisso de Estágio Obrigatório Remunerado',
  C: 'Anexo C — Termo de Compromisso de Estágio Obrigatório Não Remunerado',
}

export const TAX_ID_LABEL: Record<TaxIdType, string> = {
  cnpj: 'CNPJ (empresa)',
  cpf: 'CPF (pessoa física)',
  crea: 'CREA (registro em conselho profissional)',
}

/**
 * Template de templates/ para o anexo + natureza da concedente. Os anexos A e B só
 * existem para concedente com CNPJ (spec §8, pendente com a coordenação).
 */
export function tceTemplateFile(annex: Annex, taxIdType: TaxIdType): string | null {
  if (annex === 'C') return `tce-anexo-c-${taxIdType}.docx`
  return taxIdType === 'cnpj' ? `tce-anexo-${annex.toLowerCase()}.docx` : null
}

export type CaseStatus = 'open' | 'active' | 'extended' | 'terminated_early' | 'completed'

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  open: 'Aberto',
  // spec §8 (2026-11-27): do TCE assinado entregue até o fim das atividades.
  active: 'Arquivado temporariamente',
  extended: 'Prorrogado',
  terminated_early: 'Rescindido',
  completed: 'Encerrado',
}

export type Modality = 'conventional' | 'equivalence'

export const MODALITY_LABEL: Record<Modality, string> = {
  conventional: 'Estágio convencional',
  equivalence: 'Estágio por equivalência',
}
