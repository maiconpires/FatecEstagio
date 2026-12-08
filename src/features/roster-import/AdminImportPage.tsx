import { useState, type ChangeEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabaseClient.ts'
import { uploadStudentPhotos, type PhotoUploadResult } from '../../lib/studentPhotos.ts'
import { parseRosterFile, type ParsedRoster, type RowError } from './parseRoster.ts'
import { parsePhotosZip, type ParsedPhotos } from './photosZip.ts'

type ImportResult = {
  rows_created: number
  rows_updated: number
  rows_with_error: number
  error_details: RowError[]
  import_id: string | null
}

type Step =
  | { kind: 'idle' }
  | { kind: 'preview'; fileName: string; parsed: ParsedRoster; preview: ImportResult }
  | {
      kind: 'done'
      fileName: string
      parsed: ParsedRoster
      result: ImportResult
      photos: (PhotoUploadResult & { skipped: number }) | null
    }

type PhotosFile = { fileName: string; parsed: ParsedPhotos }

/** RAs que o servidor aceitou nesta importação (linhas válidas sem erro do servidor). */
function acceptedRas(parsed: ParsedRoster, result: ImportResult) {
  const rejected = new Set(result.error_details.map((e) => e.ra))
  return new Set(parsed.rows.map((r) => r.ra).filter((ra) => !rejected.has(ra)))
}

async function callImport(fileName: string, parsed: ParsedRoster, dryRun: boolean) {
  const { data, error } = await supabase!.rpc('import_student_roster', {
    p_file_name: fileName,
    p_rows: parsed.rows,
    p_dry_run: dryRun,
  })
  if (error) throw error
  return data as ImportResult
}

/** RF-14, RN-IMP-01..03: upload → prévia (dry run no servidor) → confirmação. */
export function AdminImportPage() {
  const [step, setStep] = useState<Step>({ kind: 'idle' })
  const [fileError, setFileError] = useState<string | null>(null)
  const [photos, setPhotos] = useState<PhotosFile | null>(null)
  const [photosError, setPhotosError] = useState<string | null>(null)
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null)
  const queryClient = useQueryClient()

  const previewMutation = useMutation({
    mutationFn: async (file: File) => {
      const parsed = parseRosterFile(file.name, await file.arrayBuffer())
      if (parsed.missingColumns.length > 0) {
        throw new Error(`Colunas obrigatórias não encontradas: ${parsed.missingColumns.join(', ')}.`)
      }
      if (parsed.rows.length === 0 && parsed.rowErrors.length === 0) {
        throw new Error('A planilha não tem linhas de alunos.')
      }
      const preview = await callImport(file.name, parsed, true)
      return { fileName: file.name, parsed, preview }
    },
    onSuccess: (s) => setStep({ kind: 'preview', ...s }),
    onError: (e) => setFileError(e.message),
  })

  const confirmMutation = useMutation({
    mutationFn: async () => {
      if (step.kind !== 'preview') throw new Error('Nada para importar.')
      const result = await callImport(step.fileName, step.parsed, false)
      let photoResult = null
      if (photos) {
        // Só fotos de alunos gravados agora: a RLS de leitura depende de student_roster.
        const ok = acceptedRas(step.parsed, result)
        const toSend = photos.parsed.photos.filter((p) => ok.has(p.ra))
        setPhotoProgress({ done: 0, total: toSend.length })
        const sent = await uploadStudentPhotos(toSend, (done, total) => setPhotoProgress({ done, total }))
        photoResult = { ...sent, skipped: photos.parsed.photos.length - toSend.length }
      }
      return { fileName: step.fileName, parsed: step.parsed, result, photos: photoResult }
    },
    onSuccess: (s) => {
      setStep({ kind: 'done', ...s })
      setPhotoProgress(null)
      queryClient.invalidateQueries({ queryKey: ['roster-imports'] })
      queryClient.invalidateQueries({ queryKey: ['student-photo'] })
    },
    onError: () => setPhotoProgress(null),
  })

  async function onPhotosFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    setPhotosError(null)
    setPhotos(null)
    if (!file) return
    try {
      const parsed = parsePhotosZip(await file.arrayBuffer())
      if (parsed.photos.length === 0) throw new Error('Nenhuma foto <RA>.jpg/.png encontrada no ZIP.')
      setPhotos({ fileName: file.name, parsed })
    } catch (err) {
      setPhotosError(err instanceof Error ? err.message : 'Não foi possível ler o ZIP.')
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    setFileError(null)
    setStep({ kind: 'idle' })
    confirmMutation.reset()
    if (file) previewMutation.mutate(file)
  }

  return (
    <>
      <h1>Importar alunos</h1>
      <p className="muted">
        Planilha <code>.xlsx</code> ou <code>.csv</code> (ex.: o CSV do exportador do SIGA) com as colunas
        RA, Nome, Nome Social, CPF, RG/RNE, Nascimento, Nacionalidade, Naturalidade, Sexo, Email
        Institucional, Email1, Email2, Telefone1, Telefone2, Curso e Semestre/Período. Obrigatórios: RA,
        Nome e Email Institucional (é o e-mail de login do aluno, único por RA; os pessoais são só contato). Alunos já existentes (mesmo RA) são atualizados; o vínculo com a
        conta e com os processos de estágio é mantido.
      </p>

      <label className="file-input">
        <input type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={previewMutation.isPending} />
      </label>
      {previewMutation.isPending && <p>Lendo planilha…</p>}
      {fileError && <p role="alert" className="error">{fileError}</p>}

      <h2>Fotos (opcional)</h2>
      <p className="muted">
        ZIP do exportador do SIGA, com um arquivo <code>RA.jpg</code> (ou <code>.png</code>) por aluno, até 1 MB
        cada. As fotos são enviadas ao confirmar a importação, só para os alunos importados nela, e ficam
        visíveis apenas ao próprio aluno e ao Coordenador de Estágio do curso.
      </p>
      <label className="file-input">
        <input type="file" accept=".zip" onChange={onPhotosFile} disabled={confirmMutation.isPending} />
      </label>
      {photosError && <p role="alert" className="error">{photosError}</p>}
      {photos && (
        <p>
          {photos.fileName}: <strong>{photos.parsed.photos.length}</strong> fotos
          {photos.parsed.ignored.length > 0 && <> ({photos.parsed.ignored.length} arquivos ignorados)</>}.{' '}
          <button type="button" onClick={() => setPhotos(null)} disabled={confirmMutation.isPending}>
            Remover
          </button>
        </p>
      )}
      {photos && photos.parsed.ignored.length > 0 && (
        <details>
          <summary>Arquivos ignorados no ZIP</summary>
          <ul>
            {photos.parsed.ignored.map((i) => (
              <li key={i.file}>
                {i.file}: {i.reason}
              </li>
            ))}
          </ul>
        </details>
      )}

      {step.kind === 'preview' && (
        <section className="card">
          <h2>Prévia — {step.fileName}</h2>
          <Summary parsed={step.parsed} result={step.preview} />
          <p>Nada foi gravado ainda. Linhas com erro serão ignoradas.</p>
          {confirmMutation.error && <p role="alert" className="error">{confirmMutation.error.message}</p>}
          <div className="actions">
            <button
              type="submit"
              onClick={() => confirmMutation.mutate()}
              disabled={confirmMutation.isPending || step.preview.rows_created + step.preview.rows_updated === 0}
            >
              {photoProgress
                ? `Enviando fotos… ${photoProgress.done}/${photoProgress.total}`
                : confirmMutation.isPending
                  ? 'Importando…'
                  : 'Confirmar importação'}
            </button>
            <button type="button" onClick={() => setStep({ kind: 'idle' })}>Cancelar</button>
          </div>
        </section>
      )}

      {step.kind === 'done' && (
        <section className="card">
          <h2>Importação concluída — {step.fileName}</h2>
          <Summary parsed={step.parsed} result={step.result} />
          {step.photos && (
            <>
              <p>
                Fotos: <strong>{step.photos.uploaded}</strong> enviadas
                {step.photos.skipped > 0 && <>, {step.photos.skipped} de alunos fora desta importação (ignoradas)</>}
                {step.photos.failed.length > 0 && <>, {step.photos.failed.length} com falha</>}.
              </p>
              {step.photos.failed.length > 0 && (
                <table>
                  <thead>
                    <tr><th>RA</th><th>Falha no envio da foto</th></tr>
                  </thead>
                  <tbody>
                    {step.photos.failed.map((f) => (
                      <tr key={f.ra}><td>{f.ra}</td><td>{f.error}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </section>
      )}

      <ImportHistory />
    </>
  )
}

function Summary({ parsed, result }: { parsed: ParsedRoster; result: ImportResult }) {
  const errors = [...parsed.rowErrors, ...result.error_details].sort((a, b) => a.row - b.row)
  return (
    <>
      <ul className="stats">
        <li><strong>{result.rows_created}</strong> novos</li>
        <li><strong>{result.rows_updated}</strong> atualizados</li>
        <li><strong>{errors.length}</strong> com erro</li>
      </ul>
      {errors.length > 0 && (
        <table>
          <thead>
            <tr><th>Linha</th><th>RA</th><th>Problema</th></tr>
          </thead>
          <tbody>
            {errors.map((e) => (
              <tr key={`${e.row}-${e.ra}`}>
                <td>{e.row}</td>
                <td>{e.ra || '—'}</td>
                <td>{e.errors.join('; ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

type ImportLog = {
  id: string
  file_name: string
  rows_created: number
  rows_updated: number
  rows_with_error: number
  created_at: string
}

function ImportHistory() {
  const { data, isPending, error } = useQuery({
    queryKey: ['roster-imports'],
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('student_roster_imports')
        .select('id, file_name, rows_created, rows_updated, rows_with_error, created_at')
        .order('created_at', { ascending: false })
        .limit(10)
      if (error) throw error
      return data as ImportLog[]
    },
  })

  return (
    <section>
      <h2>Últimas importações</h2>
      {isPending && <p>Carregando…</p>}
      {error && <p role="alert" className="error">Não foi possível carregar o histórico.</p>}
      {data && data.length === 0 && <p className="muted">Nenhuma importação ainda.</p>}
      {data && data.length > 0 && (
        <table>
          <thead>
            <tr><th>Data</th><th>Arquivo</th><th>Novos</th><th>Atualizados</th><th>Erros</th></tr>
          </thead>
          <tbody>
            {data.map((i) => (
              <tr key={i.id}>
                <td>{new Date(i.created_at).toLocaleString('pt-BR')}</td>
                <td>{i.file_name}</td>
                <td>{i.rows_created}</td>
                <td>{i.rows_updated}</td>
                <td>{i.rows_with_error}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
