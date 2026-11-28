import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabaseClient.ts'

/**
 * T016b: anexos do processo, só como apoio à análise do coordenador (spec §8,
 * 2026-11-27). Bucket privado; objeto "<case_id>/<uuid>" (migração 20261127040000).
 */
export const DOCUMENT_BUCKET = 'case-documents'
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
export const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const
export const MAX_DOCUMENTS_PER_CASE = 30

export type DocumentKind =
  | 'tce_signed' | 'pae_signed' | 'insurance_copy' | 'partial_report_signed' | 'final_report_signed'
  | 'evaluation_signed' | 'tatce_signed' | 'rtce_signed' | 'equivalence_proof' | 'org_chart' | 'other'
  | 'eq_declaration' | 'eq_ctps' | 'eq_social_contract' | 'eq_mei_registration' | 'eq_service_contract'
  | 'eq_autonomous_registration' | 'eq_rpa_receipt' | 'eq_final_report'

export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  insurance_copy: 'Cópia da apólice de seguro',
  tce_signed: 'TCE assinado (digitalizado)',
  pae_signed: 'PAE assinado (digitalizado)',
  partial_report_signed: 'Relatório parcial assinado',
  final_report_signed: 'Relatório final assinado',
  evaluation_signed: 'Avaliação do supervisor assinada',
  tatce_signed: 'Termo aditivo assinado',
  rtce_signed: 'Rescisão assinada',
  equivalence_proof: 'Comprovante de equivalência',
  org_chart: 'Organograma (relatório final)',
  other: 'Outro documento',
  // Equivalência (spec §8, 2026-11-29).
  eq_declaration: 'Declaração de vínculo assinada',
  eq_ctps: 'Carteira de Trabalho (registro)',
  eq_social_contract: 'Contrato social',
  eq_mei_registration: 'Certificado de MEI',
  eq_service_contract: 'Contrato de prestação de serviços',
  eq_autonomous_registration: 'Registro de autônomo',
  eq_rpa_receipt: 'Recibo RPA',
  eq_final_report: 'Relatório final de atividades',
}

/** Processo encerrado ou rescindido não recebe nem perde anexos (case_accepts_documents). */
export const caseAcceptsDocuments = (status: string | undefined) =>
  !!status && status !== 'completed' && status !== 'terminated_early'

/** Tipos oferecidos no envio por enquanto (os demais entram com seus documentos). */
export const UPLOAD_KINDS: DocumentKind[] = ['insurance_copy', 'tce_signed', 'pae_signed', 'evaluation_signed', 'other']

export type CaseDocument = {
  id: string
  case_id: string
  kind: DocumentKind
  storage_path: string
  file_name: string
  content_type: string
  size_bytes: number
  note: string | null
  uploaded_by: string
  uploaded_at: string
}

export function useCaseDocuments(caseId: string | undefined) {
  return useQuery({
    queryKey: ['case-documents', caseId],
    enabled: !!caseId && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('documents')
        .select('id, case_id, kind, storage_path, file_name, content_type, size_bytes, note, uploaded_by, uploaded_at')
        .eq('case_id', caseId!)
        .order('uploaded_at', { ascending: false })
      if (error) throw error
      return data as CaseDocument[]
    },
  })
}

/** Mesmas regras do bucket e da tabela (o banco confere de novo). */
export function validateDocumentFile(file: Pick<File, 'type' | 'size' | 'name'>): string | null {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) return 'Envie um arquivo PDF, JPG ou PNG.'
  if (file.size === 0) return 'O arquivo está vazio.'
  if (file.size > MAX_DOCUMENT_BYTES) return 'O arquivo passa de 5 MB. Reduza a resolução ou divida o documento.'
  if (file.name.trim().length > 200) return 'Nome do arquivo muito longo (máx. 200 caracteres).'
  return null
}

/** 1536 → "1,5 KB" */
export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB`
    : `${(n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`

/**
 * Registro primeiro, arquivo depois: o Storage só aceita objeto com registro do próprio
 * usuário. Se o envio do arquivo falhar, o registro é desfeito.
 */
export async function uploadDocument(caseId: string, kind: DocumentKind, file: File, note: string) {
  const invalid = validateDocumentFile(file)
  if (invalid) throw new Error(invalid)
  const path = `${caseId}/${crypto.randomUUID()}`
  const { data: row, error } = await supabase!
    .from('documents')
    .insert({
      case_id: caseId,
      kind,
      storage_path: path,
      file_name: file.name.trim(),
      content_type: file.type,
      size_bytes: file.size,
      note: note.trim() || null,
    })
    .select('id')
    .single()
  if (error) throw error
  const { error: upErr } = await supabase!.storage.from(DOCUMENT_BUCKET).upload(path, file, { contentType: file.type })
  if (upErr) {
    await supabase!.from('documents').delete().eq('id', row.id)
    throw upErr
  }
}

/** Arquivo primeiro (o Storage confere o registro), registro depois. */
export async function removeDocument(doc: CaseDocument) {
  const { data, error } = await supabase!.storage.from(DOCUMENT_BUCKET).remove([doc.storage_path])
  if (error) throw error
  if (!data?.length) throw new Error('Não foi possível remover o arquivo.')
  const { error: delErr } = await supabase!.from('documents').delete().eq('id', doc.id)
  if (delErr) throw delErr
}

/** Abre o arquivo numa aba nova, por URL assinada de 10 minutos. */
export async function openDocument(doc: CaseDocument) {
  // A aba é aberta antes da chamada para não ser barrada como pop-up.
  const tab = window.open('', '_blank')
  const { data, error } = await supabase!.storage.from(DOCUMENT_BUCKET).createSignedUrl(doc.storage_path, 600)
  if (error || !data) {
    tab?.close()
    throw error ?? new Error('Não foi possível abrir o arquivo.')
  }
  if (tab) tab.location.href = data.signedUrl
  else window.location.assign(data.signedUrl)
}
