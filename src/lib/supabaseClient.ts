import { createClient } from '@supabase/supabase-js'
// Antes de criar o cliente: captura o retorno do link de redefinição de senha.
import './passwordRecovery.ts'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** null quando o build não recebeu as variáveis VITE_SUPABASE_* (ver .env.example). */
// PKCE: o retorno do link de confirmação vem em ?code=… (query string) e não em
// #access_token=…, que colidiria com o HashRouter.
export const supabase = url && anonKey ? createClient(url, anonKey, { auth: { flowType: 'pkce' } }) : null

/** URL do app (sem hash) para links de confirmação enviados por e-mail. */
export const appBaseUrl = () => `${window.location.origin}${window.location.pathname}`

/**
 * Cliente só para PEDIR a redefinição de senha, em fluxo implícito: o link do modelo
 * de e-mail padrão volta com a sessão de recuperação no fragmento e funciona em
 * qualquer navegador (ver passwordRecovery.ts). Não guarda sessão.
 */
const recoveryRequester =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: {
          flowType: 'implicit',
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: 'fatec-estagio-recovery-request',
        },
      })
    : null

/**
 * E-mail de redefinição de senha (pedido pelo próprio usuário ou pelo admin para um
 * coordenador). redirectTo precisa estar em Authentication → URL Configuration →
 * Redirect URLs; se não estiver, o Supabase usa a Site URL.
 */
export const sendPasswordReset = (email: string, redirectTo = appBaseUrl()) =>
  recoveryRequester!.auth.resetPasswordForEmail(email, { redirectTo })

export type AppRole = 'student' | 'internship_coordinator' | 'admin'

export type Profile = {
  id: string
  role: AppRole
  ra: string | null
  full_name: string | null
  /** false = desativado pelo admin: sem papel no banco (current_app_role), o front só avisa. */
  active: boolean
  /** Curso(s) do Coordenador de Estágio (coordinator_courses); vazio para os demais papéis. */
  courses: string[]
}
