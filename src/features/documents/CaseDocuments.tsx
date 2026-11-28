import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../app/auth/authContext.ts'
import {
  DOCUMENT_KIND_LABEL,
  MAX_DOCUMENTS_PER_CASE,
  UPLOAD_KINDS,
  formatBytes,
  openDocument,
  removeDocument,
  uploadDocument,
  useCaseDocuments,
  validateDocumentFile,
  type CaseDocument,
  type DocumentKind,
} from './documentsData.ts'

/**
 * T016b: anexos do processo (apoio à análise; nenhum passo depende deles). Usado pelo
 * aluno (página do processo) e pelo coordenador (telas de análise).
 */
export function CaseDocuments({
  caseId,
  canUpload,
  kinds = UPLOAD_KINDS,
  description,
  lockedKinds = [],
}: {
  caseId: string
  canUpload: boolean
  /** Tipos oferecidos no envio (a equivalência tem os seus). */
  kinds?: DocumentKind[]
  /** Texto de orientação no lugar do padrão. */
  description?: string
  /** Tipos que o banco não deixa apagar agora (document_locked): sem o botão Remover. */
  lockedKinds?: DocumentKind[]
}) {
  const { profile } = useAuth()
  const docs = useCaseDocuments(caseId)
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<DocumentKind>(kinds[0])
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const isStudent = profile?.role === 'student'

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['case-documents', caseId] })
  const upload = useMutation({
    mutationFn: () => uploadDocument(caseId, kind, file!, note),
    onSuccess: () => {
      setFile(null)
      setNote('')
      if (fileInput.current) fileInput.current.value = ''
      refresh()
    },
  })
  const remove = useMutation({ mutationFn: (d: CaseDocument) => removeDocument(d), onSettled: refresh })

  const who = (d: CaseDocument) =>
    d.uploaded_by === profile?.id ? 'por você' : isStudent ? 'pela coordenação de estágio' : 'pelo aluno'
  const full = (docs.data?.length ?? 0) >= MAX_DOCUMENTS_PER_CASE

  return (
    <section className="card">
      <h2>Documentos anexados</h2>
      <p className="muted small">
        {description ??
          (isStudent
          ? 'A cópia da apólice de seguro é obrigatória para enviar o TCE. Os demais arquivos são opcionais: envie cópias que ajudem o coordenador a analisar seus documentos.'
          : 'Arquivos de apoio à análise, enviados pelo aluno ou pela coordenação. Só a cópia da apólice é exigida (no envio do TCE).')}
      </p>

      {docs.isPending && <p>Carregando…</p>}
      {docs.error && <p role="alert" className="error">Não foi possível carregar os anexos.</p>}
      {docs.data && docs.data.length === 0 && <p className="muted small">Nenhum arquivo anexado.</p>}
      {docs.data && docs.data.length > 0 && (
        <ul className="doc-list">
          {docs.data.map((d) => (
            <li key={d.id}>
              <div>
                <strong>{DOCUMENT_KIND_LABEL[d.kind]}</strong> — {d.file_name}{' '}
                <span className="muted small">
                  ({formatBytes(d.size_bytes)}, enviado {who(d)} em {new Date(d.uploaded_at).toLocaleDateString('pt-BR')})
                </span>
                {d.note && <p className="small">{d.note}</p>}
              </div>
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setOpenError(null)
                    openDocument(d).catch((e: Error) => setOpenError(e.message))
                  }}
                >
                  Abrir
                </button>
                {canUpload && d.uploaded_by === profile?.id && !lockedKinds.includes(d.kind) && (
                  <button type="button" className="secondary" onClick={() => remove.mutate(d)} disabled={remove.isPending}>
                    Remover
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {openError && <p role="alert" className="error">{openError}</p>}
      {remove.error && <p role="alert" className="error">Não foi possível remover: {remove.error.message}</p>}

      {canUpload && !full && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault()
            if (file) upload.mutate()
          }}
        >
          <div className="row">
            <label>
              Tipo
              <select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {DOCUMENT_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grow">
              Arquivo (PDF, JPG ou PNG, até 5 MB)
              <input
                ref={fileInput}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null
                  setFileError(f ? validateDocumentFile(f) : null)
                  setFile(f && !validateDocumentFile(f) ? f : null)
                }}
              />
              {fileError && <span className="error">{fileError}</span>}
            </label>
          </div>
          <label>
            Observação (opcional)
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="actions">
            <button type="submit" disabled={!file || upload.isPending}>
              {upload.isPending ? 'Enviando…' : 'Anexar arquivo'}
            </button>
          </div>
          {upload.error && <p role="alert" className="error">Não foi possível enviar: {upload.error.message}</p>}
        </form>
      )}
      {canUpload && full && (
        <p className="muted small">Limite de {MAX_DOCUMENTS_PER_CASE} arquivos por processo. Remova algum para enviar outro.</p>
      )}
    </section>
  )
}
