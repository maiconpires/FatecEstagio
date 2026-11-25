import { describe, expect, it } from 'vitest'
import { formatCnpj, formatCpf, formatMoney, isValidCep, isValidCnpj, isValidCpf, parseMoney } from './br.ts'

describe('CPF', () => {
  it('aceita CPF válido com ou sem máscara', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true)
    expect(isValidCpf('52998224725')).toBe(true)
  })
  it('recusa dígito errado, tamanho errado e repetidos', () => {
    expect(isValidCpf('529.982.247-26')).toBe(false)
    expect(isValidCpf('1234567890')).toBe(false)
    expect(isValidCpf('111.111.111-11')).toBe(false)
  })
  it('formata', () => expect(formatCpf('52998224725')).toBe('529.982.247-25'))
})

describe('CNPJ', () => {
  it('aceita CNPJ válido (inclui o da Fatec)', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true)
    expect(isValidCnpj('62.823.257/0120-26')).toBe(true)
  })
  it('recusa dígito errado e repetidos', () => {
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false)
    expect(isValidCnpj('00.000.000/0000-00')).toBe(false)
  })
  it('formata', () => expect(formatCnpj('11222333000181')).toBe('11.222.333/0001-81'))
})

describe('CEP e dinheiro', () => {
  it('CEP', () => {
    expect(isValidCep('13736-260')).toBe(true)
    expect(isValidCep('13736260')).toBe(true)
    expect(isValidCep('1373-260')).toBe(false)
  })
  it('lê valores em formato brasileiro', () => {
    expect(parseMoney('1.200,00')).toBe(1200)
    expect(parseMoney('R$ 950,5')).toBe(950.5)
    expect(parseMoney('1200')).toBe(1200)
    expect(parseMoney('12,345')).toBeNull()
    expect(parseMoney('abc')).toBeNull()
  })
  it('formata valores', () => expect(formatMoney(1200.5)).toBe('1.200,50'))
})
