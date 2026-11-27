// Números por extenso em português (horas semanais e valor da bolsa nos TCEs).

const UNITS = [
  'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze',
  'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
]
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
const HUNDREDS = [
  '', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos',
  'novecentos',
]

/** 0..999 */
function upTo999(n: number): string {
  if (n === 100) return 'cem'
  const parts: string[] = []
  const h = Math.floor(n / 100)
  const rest = n % 100
  if (h) parts.push(HUNDREDS[h])
  if (rest >= 20) {
    parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? ` e ${UNITS[rest % 10]}` : ''))
  } else if (rest || !h) {
    parts.push(UNITS[rest])
  }
  return parts.join(' e ')
}

/** "e" entre grupos só quando o resto é < 100 ou uma centena exata: "mil e duzentos", "mil duzentos e um". */
const joiner = (rest: number) => (rest < 100 || rest % 100 === 0 ? ' e ' : ' ')

/** Inteiro de 0 a 999.999.999 por extenso: 1200 → "mil e duzentos". */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new RangeError(`Número fora do intervalo: ${n}`)
  if (n < 1000) return upTo999(n)
  const millions = Math.floor(n / 1_000_000)
  const thousands = Math.floor((n % 1_000_000) / 1000)
  const rest = n % 1000

  const groups: [string, number][] = []
  if (millions) groups.push([millions === 1 ? 'um milhão' : `${upTo999(millions)} milhões`, millions * 1_000_000])
  if (thousands) groups.push([thousands === 1 ? 'mil' : `${upTo999(thousands)} mil`, thousands * 1000])
  if (rest) groups.push([upTo999(rest), rest])

  let out = groups[0][0]
  for (let i = 1; i < groups.length; i++) out += joiner(groups[i][1]) + groups[i][0]
  return out
}

/** 1200.5 → "mil e duzentos reais e cinquenta centavos". */
export function moneyToWords(value: number): string {
  const cents = Math.round(value * 100)
  if (!Number.isFinite(value) || cents < 0) throw new RangeError(`Valor inválido: ${value}`)
  const reais = Math.floor(cents / 100)
  const c = cents % 100
  const parts: string[] = []
  if (reais) {
    // "um milhão de reais", mas "um milhão e duzentos reais".
    const de = reais % 1_000_000 === 0 ? ' de' : ''
    parts.push(`${numberToWords(reais)}${de} ${reais === 1 ? 'real' : 'reais'}`)
  }
  if (c || !reais) parts.push(`${numberToWords(c)} ${c === 1 ? 'centavo' : 'centavos'}`)
  return parts.join(' e ')
}
