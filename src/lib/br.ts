/** Validação e formatação de documentos e valores brasileiros. */

export const onlyDigits = (s: string) => s.replace(/\D/g, '')

const allSame = (d: string) => /^(\d)\1*$/.test(d)

export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value)
  if (d.length !== 11 || allSame(d)) return false
  const check = (len: number) => {
    let sum = 0
    for (let i = 0; i < len; i++) sum += +d[i] * (len + 1 - i)
    const r = (sum * 10) % 11
    return r === 10 ? 0 : r
  }
  return check(9) === +d[9] && check(10) === +d[10]
}

export function isValidCnpj(value: string): boolean {
  const d = onlyDigits(value)
  if (d.length !== 14 || allSame(d)) return false
  const check = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const sum = weights.reduce((acc, w, i) => acc + w * +d[i], 0)
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }
  return check(12) === +d[12] && check(13) === +d[13]
}

export function formatCpf(value: string): string {
  const d = onlyDigits(value)
  return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : value
}

export function formatCnpj(value: string): string {
  const d = onlyDigits(value)
  return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : value
}

export const isValidCep = (value: string) => /^\d{5}-?\d{3}$/.test(value.trim())

/** "1.200,50" | "1200,5" | "1200" → 1200.5; null se não for um valor válido. */
export function parseMoney(value: string): number | null {
  const v = value.trim().replace(/^R\$\s*/, '')
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(v)) return null
  return Number(v.replace(/\./g, '').replace(',', '.'))
}

/** 1200.5 → "1.200,50" */
export const formatMoney = (n: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
