import { useRef } from 'react'
import { createPortal } from 'react-dom'

/** Conteúdo de um popup de ajuda de campo: linguagem simples, com exemplo. */
export interface HelpTopic {
  title: string
  /** O que escrever, em 1 ou 2 frases. */
  what: string
  tipsTitle?: string
  tips: string[]
  example: string
  avoid: string
}

/**
 * Botão "?" ao lado do rótulo de um campo que abre um popup (`<dialog>` modal) com
 * orientação e exemplo. O diálogo vai para o `body` por portal: dentro de um `<label>`,
 * um clique no texto dele focaria o campo.
 */
export function HelpTip({ topic }: { topic: HelpTopic }) {
  const ref = useRef<HTMLDialogElement>(null)
  const close = () => ref.current?.close()
  return (
    <>
      <button
        type="button"
        className="help-btn"
        aria-label={`Como preencher: ${topic.title}`}
        title="Como preencher"
        onClick={(e) => {
          e.preventDefault()
          ref.current?.showModal()
        }}
      >
        ?
      </button>
      {createPortal(
        <dialog
          ref={ref}
          className="help-dialog"
          aria-label={topic.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <div className="help-body">
            <h2>{topic.title}</h2>
            <p>{topic.what}</p>
            <h3>{topic.tipsTitle ?? 'Perguntas que ajudam'}</h3>
            <ul>
              {topic.tips.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <h3>Exemplo</h3>
            <blockquote>{topic.example}</blockquote>
            <h3>Evite</h3>
            <p>{topic.avoid}</p>
            <div className="actions">
              <button type="button" onClick={close} autoFocus>
                Entendi
              </button>
            </div>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
