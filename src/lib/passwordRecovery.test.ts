import { describe, expect, it } from 'vitest'
import { parseRecoveryHash } from './passwordRecovery.ts'

describe('parseRecoveryHash', () => {
  it('lê a sessão de recuperação do fragmento devolvido pelo Supabase', () => {
    expect(
      parseRecoveryHash('#access_token=aaa&expires_at=1&expires_in=3600&refresh_token=rrr&token_type=bearer&type=recovery'),
    ).toEqual({ access_token: 'aaa', refresh_token: 'rrr' })
  })
  it('link vencido ou já usado vira erro', () => {
    expect(parseRecoveryHash('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid')).toEqual({
      error: 'otp_expired',
    })
  })
  it('ignora rotas do app e fragmentos que não são de recuperação', () => {
    expect(parseRecoveryHash('#/login')).toBeNull()
    expect(parseRecoveryHash('#/redefinir-senha')).toBeNull()
    expect(parseRecoveryHash('')).toBeNull()
    expect(parseRecoveryHash('#access_token=aaa&refresh_token=rrr&type=signup')).toBeNull()
  })
})
