import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { at, d, type Box } from './guideUtils.ts'

/**
 * Peças dos guias ilustrados (DeliveryGuide, PartialReportGuide, AmendmentGuide): passos, cenas animadas e
 * páginas reais dos templates com dados fictícios (npm run build:guide-images), com
 * assinaturas, carimbos e rubricas desenhados por cima em % da página.
 */

export type { Box }
/** Recorte da página: [x1, x2, y1, y2] em %. */
export type CropBox = [number, number, number, number]

const SIG_PATH = 'M4 30 C 10 8, 20 4, 18 26 S 30 36, 38 18 S 52 6, 50 26 S 64 34, 72 16 S 88 10, 92 26 C 96 34, 104 22, 116 20'
const RUB_PATH = 'M3 15 C 7 3, 13 3, 11 14 S 20 18, 25 6 C 27 3, 30 12, 37 9'

function jump(e: MouseEvent, id: string) {
  // HashRouter usa o # para a rota: rola até o passo sem trocar a URL.
  e.preventDefault()
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** Trilha de passos clicável no topo do guia. */
export function Trail({ steps }: { steps: [id: string, label: string][] }) {
  return (
    <ol className="trail" aria-label="Passos">
      {steps.map(([id, label], i) => (
        <li key={id}>
          <a href={`#${id}`} onClick={(e) => jump(e, id)}>
            <span className="n">{i + 1}</span>
            {label}
          </a>
        </li>
      ))}
    </ol>
  )
}

export function Step({ id, n, title, note, children }: { id: string; n: number; title: string; note?: string; children: ReactNode }) {
  return (
    <article className="step" id={id}>
      <div className="step-head">
        <span className="n">{n}</span>
        <h3>
          {title} {note && <span className="muted small">{note}</span>}
        </h3>
      </div>
      {children}
    </article>
  )
}

/** Cena animada: toca quando aparece na tela; "Ver de novo" remonta e repete. */
export function Scene({ caption, children }: { caption?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const [run, setRun] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return setRun(1)
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRun((r) => r || 1)
          io.disconnect()
        }
      },
      { threshold: 0.35 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <figure ref={ref} className={`scene${run ? ' play' : ''}`}>
      <button type="button" className="replay" onClick={() => setRun((r) => r + 1)}>
        ↻ Ver de novo
      </button>
      <div key={run}>{children}</div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  )
}

export function Crop({ title, src, alt, box: [x1, x2, y1, y2], children }: { title: string; src: string; alt: string; box: CropBox; children: ReactNode }) {
  const style: CSSProperties = {
    position: 'absolute',
    left: `${-(x1 / (x2 - x1)) * 100}%`,
    width: `${(100 / (x2 - x1)) * 100}%`,
    top: `${-(y1 / (y2 - y1)) * 100}%`,
  }
  return (
    <div>
      <p className="doc-title">{title}</p>
      <div className="crop" style={{ aspectRatio: `${910 * (x2 - x1)} / ${1287 * (y2 - y1)}` }}>
        <div style={style}>
          <div className="page">
            <img src={src} alt={alt} />
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

export function Zone({ kind, box, tag }: { kind: 'hl' | 'fatec'; box: Box; tag: string }) {
  return (
    <div className={`zone ${kind}`} style={at(box)}>
      <span className={`tag ${kind === 'fatec' ? 'inside grey' : 'top'}`}>{tag}</span>
    </div>
  )
}

export function Sig({ box, color, delay }: { box: Box; color: 'blue' | 'black'; delay?: number }) {
  return (
    <svg
      className={`sig ${color}${delay !== undefined ? ' a-draw' : ''}`}
      style={{ ...at(box), ...(delay !== undefined ? d(delay) : {}) }}
      viewBox="0 0 120 40"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path pathLength={1} d={SIG_PATH} />
    </svg>
  )
}

function Rub({ slot, color, delay }: { slot: 'r1' | 'r2'; color: 'blue' | 'black'; delay?: number }) {
  return (
    <svg className={`sig rub ${slot} ${color}${delay !== undefined ? ' a-draw' : ''}`} style={delay !== undefined ? d(delay) : undefined} viewBox="0 0 40 20" aria-hidden="true">
      <path pathLength={1} d={RUB_PATH} />
    </svg>
  )
}

export function Stamp({ kind, box: [l, t, w], delay, children }: { kind: 'red' | 'round'; box: [number, number, number]; delay: number; children: ReactNode }) {
  return (
    <div className={`stamp ${kind} a-stamp`} style={{ left: `${l}%`, top: `${t}%`, width: `${w}%`, ...d(delay) }}>
      <span>{children}</span>
    </div>
  )
}

/** Texto escrito à mão (ex.: uma data) em [left, top] % da página. */
export function Hand({ at: [l, t], delay, children }: { at: [number, number]; delay: number; children: ReactNode }) {
  return (
    <span className="hand a-fade" style={{ left: `${l}%`, top: `${t}%`, ...d(delay) }}>
      {children}
    </span>
  )
}

export type ThumbPage = { src: string; label: string; rubricate: boolean; gap?: boolean }

/** Miniaturas das páginas com as rubricas do aluno (azul) e, depois, do supervisor (preto). */
export function Thumbs({ pages, who }: { pages: ThumbPage[]; who: 'student' | 'supervisor' }) {
  return (
    <div className="thumbs">
      {pages.map(({ src, label, rubricate, gap }, i) => {
        const delay = 0.3 + i * 0.5
        return (
          <div className={`thumb${rubricate ? '' : ' nope'}${gap ? ' gap' : ''}`} key={label}>
            <div className="page">
              <img src={src} alt={label} />
              {rubricate && who === 'student' && <Rub slot="r1" color="blue" delay={delay} />}
              {rubricate && who === 'supervisor' && (
                <>
                  <Rub slot="r1" color="blue" />
                  <Rub slot="r2" color="black" delay={delay} />
                </>
              )}
              {!rubricate && <span className="badge">Página das assinaturas: não rubrique</span>}
            </div>
            <p>{label}</p>
          </div>
        )
      })}
    </div>
  )
}

export function Stack({ src, alt, children }: { src: string; alt: string; children?: ReactNode }) {
  return (
    <span className="stack-wrap">
      <span className="stack">
        <span className="page">
          <img src={src} alt={alt} />
          {children}
        </span>
      </span>
    </span>
  )
}

const SHEETS: [n: number, dx: number, dy: number, delay: number][] = [
  [1, 0, 0, 0.2],
  [2, 34, 8, 1],
  [3, 68, 16, 1.8],
]

export function Printer({ copies = 3 }: { copies?: 1 | 2 | 3 }) {
  const sheets = copies === 1 ? [[1, 34, 8, 0.2] as const] : SHEETS.slice(0, copies)
  return (
    <svg viewBox="0 0 240 210" role="img" aria-label={copies === 1 ? 'Impressora soltando 1 via' : `Impressora soltando ${copies} vias`}>
      {sheets.map(([n, dx, dy, delay]) => (
        <g key={n} transform={`translate(${dx} ${dy})`}>
          <g className="a-sheet" style={d(delay)}>
            <rect x="58" y="100" width="64" height="72" fill="#fff" stroke="#9aa3ad" />
            <text x="62" y="122" fontSize="11" fontWeight="700" fill="#b20000">
              {copies === 1 ? '1 via' : `Via ${n}`}
            </text>
            <rect x="63" y="130" width="50" height="3" fill="#d9dde3" />
            <rect x="63" y="138" width="42" height="3" fill="#d9dde3" />
            <rect x="63" y="146" width="48" height="3" fill="#d9dde3" />
          </g>
        </g>
      ))}
      <rect x="70" y="8" width="100" height="30" rx="3" fill="#fff" stroke="#9aa3ad" />
      <rect x="30" y="34" width="180" height="72" rx="12" fill="#5f6b7a" />
      <rect x="30" y="34" width="180" height="20" rx="10" fill="#77828f" />
      <rect x="58" y="96" width="124" height="8" rx="3" fill="#2f343c" />
      <circle cx="186" cy="72" r="6" fill="#5cc97a" />
      <rect x="44" y="66" width="60" height="10" rx="3" fill="#8b96a3" />
    </svg>
  )
}

/** Balcão da Secretaria Acadêmica recebendo os papéis (com ou sem a cópia da apólice). */
export function Counter({ policy }: { policy: boolean }) {
  return (
    <svg viewBox="0 0 300 190" role="img" aria-label="Documentos entregues no balcão da Secretaria Acadêmica">
      <rect x="40" y="10" width="220" height="34" rx="6" fill="#b20000" />
      <text x="150" y="33" textAnchor="middle" fontSize="15" fontWeight="800" fill="#fff">
        SECRETARIA ACADÊMICA
      </text>
      <rect x="60" y="44" width="4" height="22" fill="#77828f" />
      <rect x="236" y="44" width="4" height="22" fill="#77828f" />
      <rect x="10" y="128" width="280" height="16" rx="3" fill="#8b96a3" />
      <rect x="22" y="144" width="256" height="44" fill="#5f6b7a" />
      <g className="a-slide" style={d(0.3)}>
        <rect x="112" y="104" width="76" height="24" fill="#fff" stroke="#9aa3ad" />
        <rect x="108" y="98" width="76" height="24" fill="#fff" stroke="#9aa3ad" />
        <rect x="104" y="92" width="76" height="24" fill="#fff" stroke="#9aa3ad" />
        <rect x="114" y="100" width="40" height="3" fill="#c9cdd3" />
        <rect x="114" y="106" width="56" height="3" fill="#c9cdd3" />
        {policy && (
          <>
            <rect x="196" y="110" width="52" height="18" fill="#fff" stroke="#1f4fa0" />
            <text x="222" y="123" textAnchor="middle" fontSize="8" fontWeight="700" fill="#1f4fa0">
              APÓLICE
            </text>
          </>
        )}
      </g>
    </svg>
  )
}

/** Linha da tela do sistema mudando de situação (ex.: "Aprovado para impressão" → "Assinado ✓"). */
export function StatusRow({ label, delay, before = 'Aprovado para impressão', after = 'Assinado ✓' }: { label: string; delay: number; before?: string; after?: string }) {
  return (
    <div className="mock-row">
      <span>{label}</span>
      <span className="status">
        <span className="before" style={d(delay)}>
          {before}
        </span>
        <span className="after" style={d(delay)}>
          {after}
        </span>
      </span>
    </div>
  )
}

export function PolicySheet() {
  return (
    <svg viewBox="0 0 92 124" width="92" className="policy" aria-hidden="true">
      <rect x="1" y="1" width="90" height="122" fill="#fff" stroke="#c9cdd3" />
      <rect x="12" y="14" width="68" height="8" fill="#1f4fa0" />
      <g fill="#c9cdd3">
        <rect x="12" y="32" width="68" height="4" />
        <rect x="12" y="42" width="60" height="4" />
        <rect x="12" y="52" width="66" height="4" />
        <rect x="12" y="62" width="50" height="4" />
        <rect x="12" y="80" width="68" height="4" />
        <rect x="12" y="90" width="58" height="4" />
      </g>
      <text x="46" y="114" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1f4fa0">
        APÓLICE
      </text>
    </svg>
  )
}

const DAYS: [wd: string, big: string, label: ReactNode, kind: 'give' | 'biz' | 'off' | 'go'][] = [
  ['Qua', '📄', 'Você entrega', 'give'],
  ['Qui', '1', 'dia útil', 'biz'],
  ['Sex', '2', 'dias úteis', 'biz'],
  ['Sáb', '–', 'não conta', 'off'],
  ['Dom', '–', 'não conta', 'off'],
  ['Seg', '3', 'dias úteis', 'biz'],
  ['Ter', '4', 'dias úteis', 'biz'],
  ['Qua', '5 ✓', <><strong>a partir daqui</strong> pode retirar</>, 'go'],
]

/** Ordem de cada dia útil na contagem (atraso da animação). */
const DAY_ORDER = DAYS.map((_, i) => DAYS.slice(0, i + 1).filter(([, , , k]) => k === 'biz' || k === 'go').length)

export function Calendar() {
  return (
    <div className="cal">
      {DAYS.map(([wd, big, label, kind], i) => {
        const counted = kind === 'biz' || kind === 'go'
        return (
          <div key={i} className={`day ${kind}${counted ? ' a-day' : ''}`} style={counted ? d(0.4 * DAY_ORDER[i]) : undefined}>
            <div className="wd">{wd}</div>
            <div className="big">{big}</div>
            <div className="lbl">{label}</div>
          </div>
        )
      })}
    </div>
  )
}

export function Copies() {
  const sheets: [n: number, x: number, delay: number][] = [
    [1, -140, 0.3],
    [2, 0, 0.9],
    [3, 140, 1.5],
  ]
  return (
    <svg viewBox="0 0 360 170" className="copies" role="img" aria-label="As 3 vias: uma para a Fatec, uma para você, uma para a empresa">
      <g transform="translate(40 112)">
        <path d="M-30 20 V-6 L0 -24 L30 -6 V20 Z" fill="#b20000" />
        <rect x="-8" y="2" width="16" height="18" fill="#fff" />
        <text y="44" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">
          Fatec
        </text>
      </g>
      <g transform="translate(180 112)">
        <circle cy="-12" r="11" fill="#1f4fa0" />
        <path d="M-20 20 Q-20 0 0 0 Q20 0 20 20 Z" fill="#1f4fa0" />
        <text y="44" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">
          Você
        </text>
      </g>
      <g transform="translate(320 112)">
        <path d="M-30 20 V-4 L-14 -14 V-4 L2 -14 V-4 L18 -14 V-24 H30 V20 Z" fill="#5f6b7a" />
        <text y="44" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">
          Empresa
        </text>
      </g>
      {sheets.map(([n, x, delay]) => (
        <g key={n} className="a-fly" style={{ '--x': `${x}px`, '--y': '18px', ...d(delay) } as CSSProperties}>
          <g transform="translate(160 8)">
            <rect width="40" height="50" fill="#fff" stroke="#9aa3ad" />
            <text x="20" y="30" textAnchor="middle" fontSize="10" fontWeight="700" fill="#b20000">
              Via {n}
            </text>
          </g>
        </g>
      ))}
    </svg>
  )
}
