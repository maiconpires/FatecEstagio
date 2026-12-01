/**
 * Orientações públicas: páginas de instrução abertas sem login, que o coordenador de
 * estágio envia por link (WhatsApp, e-mail…) ao responder dúvidas. Só conteúdo geral,
 * nunca dado de aluno ou de processo. Para um guia novo: entrada aqui + componente em
 * GuidePages.tsx (GUIDE_CONTENT).
 */
export type Guide = { slug: string; title: string; summary: string }

export const GUIDES: Guide[] = [
  {
    slug: 'entrega-tce-pae',
    title: 'Como imprimir, assinar e entregar o TCE e o PAE',
    summary: 'O que fazer depois que o TCE e o PAE são aprovados para impressão: vias, assinaturas, rubricas, carimbos, entrega e retirada na Secretaria.',
  },
  {
    slug: 'entrega-relatorio-parcial',
    title: 'Como imprimir, assinar e entregar o Relatório Parcial',
    summary: 'O que fazer depois que o relatório de atividades parcial é aprovado para impressão: assinaturas, rubricas, carimbos e entrega na Secretaria.',
  },
  {
    slug: 'entrega-termo-aditivo',
    title: 'Como imprimir, assinar e entregar o Termo Aditivo',
    summary: 'O que fazer depois que o termo aditivo (prorrogação do estágio) é aprovado para impressão: prazo, vias, assinaturas, rubricas, carimbo, entrega e retirada na Secretaria.',
  },
  {
    slug: 'entrega-relatorio-final',
    title: 'Como imprimir, assinar e entregar o Relatório Final',
    summary: 'O que fazer depois que o relatório final é aprovado: 1 via encadernada, rubricas em todas as folhas, Avaliação de Desempenho do supervisor em papel timbrado e entrega na Secretaria.',
  },
]

export const guideBySlug = (slug: string | undefined) => GUIDES.find((g) => g.slug === slug)

/**
 * Endereço público do sistema: VITE_PUBLIC_URL (ex.: https://usuario.github.io/FatecEstagio/)
 * ou, sem ela, o endereço em que o sistema está aberto agora.
 */
export function publicBaseUrl(loc: Pick<Location, 'origin' | 'pathname'> = window.location): string {
  const configured = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim()
  const base = configured || loc.origin + loc.pathname
  // ".../index.html" fica como está; diretório ganha a barra final.
  return base.endsWith('/') || base.endsWith('.html') ? base : base + '/'
}

/** Link para colar no WhatsApp/e-mail (HashRouter: a rota vai depois do #). */
export const guideUrl = (slug: string, loc?: Pick<Location, 'origin' | 'pathname'>) =>
  `${publicBaseUrl(loc)}#/orientacoes/${slug}`

/** Link montado a partir de localhost: só funciona neste computador. */
export const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.|\[::1\])/.test(url)
