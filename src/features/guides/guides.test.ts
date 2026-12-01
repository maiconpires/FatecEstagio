import { describe, expect, it } from 'vitest'
import { GUIDES, guideBySlug, guideUrl, isLocalUrl } from './guides.ts'

describe('links das orientações', () => {
  it('monta o link com a rota depois do # (HashRouter)', () => {
    expect(guideUrl('entrega-tce-pae', { origin: 'https://fatec.github.io', pathname: '/FatecEstagio/' })).toBe(
      'https://fatec.github.io/FatecEstagio/#/orientacoes/entrega-tce-pae',
    )
  })
  it('completa a barra do diretório e mantém o index.html', () => {
    expect(guideUrl('x', { origin: 'https://fatec.github.io', pathname: '/FatecEstagio' })).toBe(
      'https://fatec.github.io/FatecEstagio/#/orientacoes/x',
    )
    expect(guideUrl('x', { origin: 'https://fatec.github.io', pathname: '/FatecEstagio/index.html' })).toBe(
      'https://fatec.github.io/FatecEstagio/index.html#/orientacoes/x',
    )
  })
  it('reconhece link de localhost (só abre no computador do coordenador)', () => {
    expect(isLocalUrl('http://localhost:5173/#/orientacoes/x')).toBe(true)
    expect(isLocalUrl('http://127.0.0.1:4173/#/orientacoes/x')).toBe(true)
    expect(isLocalUrl('https://fatec.github.io/FatecEstagio/#/orientacoes/x')).toBe(false)
  })
  it('slugs únicos e encontráveis', () => {
    expect(new Set(GUIDES.map((g) => g.slug)).size).toBe(GUIDES.length)
    expect(guideBySlug('entrega-tce-pae')?.title).toMatch(/TCE e o PAE/)
    expect(guideBySlug('entrega-relatorio-parcial')?.title).toMatch(/Relatório Parcial/)
    expect(guideBySlug('entrega-termo-aditivo')?.title).toMatch(/Termo Aditivo/)
    expect(guideBySlug('entrega-relatorio-final')?.title).toMatch(/Relatório Final/)
    expect(guideBySlug('nao-existe')).toBeUndefined()
  })
})
