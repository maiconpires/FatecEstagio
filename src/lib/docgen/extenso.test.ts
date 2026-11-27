import { describe, expect, it } from 'vitest'
import { moneyToWords, numberToWords } from './extenso.ts'

describe('numberToWords', () => {
  it.each([
    [0, 'zero'],
    [1, 'um'],
    [14, 'quatorze'],
    [20, 'vinte'],
    [21, 'vinte e um'],
    [30, 'trinta'],
    [100, 'cem'],
    [101, 'cento e um'],
    [115, 'cento e quinze'],
    [250, 'duzentos e cinquenta'],
    [999, 'novecentos e noventa e nove'],
    [1000, 'mil'],
    [1001, 'mil e um'],
    [1200, 'mil e duzentos'],
    [1250, 'mil duzentos e cinquenta'],
    [2030, 'dois mil e trinta'],
    [21000, 'vinte e um mil'],
    [100000, 'cem mil'],
    [1000000, 'um milhão'],
    [3000100, 'três milhões e cem'],
  ])('%i → %s', (n, words) => expect(numberToWords(n)).toBe(words))

  it('recusa não inteiro e negativo', () => {
    expect(() => numberToWords(1.5)).toThrow()
    expect(() => numberToWords(-1)).toThrow()
  })
})

describe('moneyToWords', () => {
  it.each([
    [1200, 'mil e duzentos reais'],
    [1, 'um real'],
    [1518.5, 'mil quinhentos e dezoito reais e cinquenta centavos'],
    [800.01, 'oitocentos reais e um centavo'],
    [0.3, 'trinta centavos'],
    [0, 'zero centavos'],
    [1000000, 'um milhão de reais'],
  ])('%d → %s', (v, words) => expect(moneyToWords(v)).toBe(words))
})
