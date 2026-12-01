import { useEffect, useRef, useState } from 'react'
import { useQuery, type QueryKey } from '@tanstack/react-query'

type Props<T extends { pending: string[] }> = {
  queryKey: QueryKey
  fetchData: () => Promise<T>
  buildBlob: (data: T) => Promise<Blob>
  label: string
}

/**
 * Espelho de um documento (spec §8, 2026-11-27): o próprio .docx preenchido,
 * renderizado no navegador com docx-preview — o coordenador aprova exatamente o que
 * será impresso. Enquanto houver pendências, mostra a lista em vez do documento.
 */
export function DocxMirror<T extends { pending: string[] }>({ queryKey, fetchData, buildBlob, label }: Props<T>) {
  const data = useQuery({ queryKey, queryFn: fetchData })

  if (data.isPending) return <p>Montando o espelho…</p>
  if (data.error) {
    return (
      <p role="alert" className="error">
        Não foi possível montar o espelho: {data.error.message}
      </p>
    )
  }
  if (data.data.pending.length > 0) {
    return (
      <div className="notice">
        <p>O espelho aparece quando não faltar nenhum dado:</p>
        <ul>
          {data.data.pending.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
    )
  }
  return <RenderedDocx data={data.data} buildBlob={buildBlob} label={label} />
}

function RenderedDocx<T>({ data, buildBlob, label }: { data: T; buildBlob: (data: T) => Promise<Blob>; label: string }) {
  const container = useRef<HTMLDivElement>(null)
  // A função muda a cada render do pai; só os dados devem refazer o documento.
  const build = useRef(buildBlob)
  useEffect(() => {
    build.current = buildBlob
  }, [buildBlob])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [blob, { renderAsync }] = await Promise.all([build.current(data), import('docx-preview')])
        if (cancelled || !container.current) return
        container.current.replaceChildren()
        // experimental: calcula as paradas de tabulação. Sem isso o docx-preview desenha todo tab como um espaço
        // curto, e linhas de preencher (tab sublinhado, ex.: "Aceite do supervisor: ______") quase somem.
        await renderAsync(blob, container.current, undefined, { inWrapper: true, breakPages: true, experimental: true })
        setError(null)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [data])

  return (
    <>
      {error && (
        <p role="alert" className="error">
          Não foi possível montar o espelho: {error}
        </p>
      )}
      <div ref={container} className="docx-mirror" aria-label={label} />
    </>
  )
}
