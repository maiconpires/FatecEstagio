import { describe, expect, it } from 'vitest'
import { maskCep, maskCnpj, maskCpf, maskMoney, maskPhone } from './masks.ts'

describe('máscaras', () => {
  it('CPF, CNPJ e CEP formatam parcial e completo, ignorando o que não é dígito', () => {
    expect(maskCpf('529982')).toBe('529.982')
    expect(maskCpf('52998224725')).toBe('529.982.247-25')
    expect(maskCpf('529.982.247-2599')).toBe('529.982.247-25')
    expect(maskCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(maskCnpj('1122')).toBe('11.22')
    expect(maskCep('13730000')).toBe('13730-000')
    expect(maskCep('1373')).toBe('1373')
  })

  it('telefone fixo e celular', () => {
    expect(maskPhone('1936560000')).toBe('(19) 3656-0000')
    expect(maskPhone('19999990000')).toBe('(19) 99999-0000')
    expect(maskPhone('19')).toBe('(19')
  })

  it('dinheiro da direita para a esquerda', () => {
    expect(maskMoney('5')).toBe('0,05')
    expect(maskMoney('120000')).toBe('1.200,00')
    expect(maskMoney('1.200,005')).toBe('12.000,05')
    expect(maskMoney('')).toBe('')
    expect(maskMoney('000')).toBe('0,00')
  })
})
