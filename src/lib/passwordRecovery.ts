/**
 * Retorno do link de redefinição de senha (modelo de e-mail PADRÃO do Supabase — no
 * plano gratuito o modelo não pode ser editado sem SMTP próprio).
 *
 * O pedido de redefinição sai por um cliente em fluxo implícito (sendPasswordReset),
 * então o Supabase volta ao app com a sessão de recuperação no fragmento:
 *   https://…/FatecEstagio/#access_token=…&refresh_token=…&type=recovery
 * ou, com link vencido/usado, #error=…&error_code=otp_expired&…
 * Isso funciona em qualquer navegador (o PKCE só funcionaria no navegador que pediu, o
 * que nunca é o caso quando o admin pede para um coordenador).
 *
 * O fragmento colidiria com o HashRouter e o cliente principal (PKCE) o recusaria;
 * por isso este módulo é importado por supabaseClient.ts ANTES de criar o cliente:
 * guarda os tokens na sessionStorage da aba, troca a URL por #/redefinir-senha e a
 * página de nova senha usa os tokens só ao salvar.
 */

export type RecoveryLink = { access_token: string; refresh_token: string } | { error: string }

const KEY = 'fatec-estagio:recovery'

/** Interpreta o fragmento da URL. null = não é retorno de redefinição de senha. */
export function parseRecoveryHash(hash: string): RecoveryLink | null {
  // Rotas do app começam com "#/"; o retorno do Auth é "#chave=valor&…".
  if (!hash.startsWith('#') || hash.startsWith('#/')) return null
  const p = new URLSearchParams(hash.slice(1))
  const access_token = p.get('access_token')
  const refresh_token = p.get('refresh_token')
  if (p.get('type') === 'recovery' && access_token && refresh_token) return { access_token, refresh_token }
  const error = p.get('error_code') || p.get('error')
  return error ? { error } : null
}

function captureRecoveryLink() {
  if (typeof window === 'undefined') return
  const link = parseRecoveryHash(window.location.hash)
  if (!link) return
  try {
    sessionStorage.setItem(KEY, JSON.stringify(link))
  } catch {
    // sessionStorage indisponível: a página de nova senha pede um novo link.
  }
  // Tira os tokens da barra de endereço/histórico e vai para a página de nova senha.
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/redefinir-senha`)
}

captureRecoveryLink()

export function getRecoveryLink(): RecoveryLink | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as RecoveryLink) : null
  } catch {
    return null
  }
}

export function clearRecoveryLink() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // nada a limpar
  }
}
