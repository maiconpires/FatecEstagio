import { useState, type CSSProperties } from 'react'

/** [left, top, width, height] em % da página. */
export type Box = [left: number, top: number, width: number, height: number]

/** Atraso da animação (variável CSS --d). */
export const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties

export const at = ([l, t, w, h]: Box): CSSProperties => ({ left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${h}%` })

/** Animações só sem "reduzir movimento"; sem elas tudo aparece no estado final. */
export function useMotion() {
  const [motion] = useState(() => typeof window !== 'undefined' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  return motion
}
