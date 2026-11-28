// Máscaras de digitação (formatam enquanto o usuário digita). A validação continua nos
// schemas zod e no banco; aqui só a forma.
import type { UseFormRegisterReturn } from 'react-hook-form'
import { onlyDigits } from './br.ts'

export type Mask = (value: string) => string

/** Aplica um padrão com "#" para cada dígito, até onde houver dígitos. */
function pattern(digits: string, shape: string): string {
  let out = ''
  let i = 0
  for (const ch of shape) {
    if (i >= digits.length) break
    if (ch === '#') out += digits[i++]
    else out += ch
  }
  return out
}

export const maskCpf: Mask = (v) => pattern(onlyDigits(v).slice(0, 11), '###.###.###-##')
export const maskCnpj: Mask = (v) => pattern(onlyDigits(v).slice(0, 14), '##.###.###/####-##')
export const maskCep: Mask = (v) => pattern(onlyDigits(v).slice(0, 8), '#####-###')

/** (19) 3656-0000 ou (19) 99999-0000 */
export const maskPhone: Mask = (v) => {
  const d = onlyDigits(v).slice(0, 11)
  return pattern(d, d.length > 10 ? '(##) #####-####' : '(##) ####-####')
}

/** Dinheiro digitado da direita para a esquerda: "120000" → "1.200,00". */
export const maskMoney: Mask = (v) => {
  const d = onlyDigits(v).replace(/^0+(?=\d)/, '').slice(0, 9)
  if (!d) return ''
  const cents = d.padStart(3, '0')
  const int = cents.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${int},${cents.slice(-2)}`
}

/** Envolve o register do react-hook-form para formatar o valor a cada digitação. */
export function withMask(reg: UseFormRegisterReturn, mask: Mask): UseFormRegisterReturn {
  return {
    ...reg,
    onChange: (e: Parameters<UseFormRegisterReturn['onChange']>[0]) => {
      const input = e.target as HTMLInputElement
      input.value = mask(input.value)
      return reg.onChange(e)
    },
  }
}

/**
 * Caixa alta enquanto digita, sem mover o cursor (spec §8, 2026-11-28). O banco também
 * grava esses campos em maiúsculas (trigger uppercase_columns).
 */
export function withUpper(reg: UseFormRegisterReturn): UseFormRegisterReturn {
  return {
    ...reg,
    onChange: (e: Parameters<UseFormRegisterReturn['onChange']>[0]) => {
      const input = e.target as HTMLInputElement
      const upper = input.value.toUpperCase()
      if (upper !== input.value) {
        const { selectionStart, selectionEnd } = input
        input.value = upper
        if (selectionStart !== null && selectionEnd !== null) input.setSelectionRange(selectionStart, selectionEnd)
      }
      return reg.onChange(e)
    },
  }
}

