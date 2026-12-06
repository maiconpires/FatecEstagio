import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** null quando o build não recebeu as variáveis VITE_SUPABASE_* (ver .env.example). */
// PKCE: o retorno do link de confirmação vem em ?code=… (query string) e não em
// #access_token=…, que colidiria com o HashRouter.
export const supabase = url && anonKey ? createClient(url, anonKey, { auth: { flowType: 'pkce' } }) : null

/** URL do app (sem hash) para links de confirmação enviados por e-mail. */
export const appBaseUrl = () => `${window.location.origin}${window.location.pathname}`

/**
 * E-mail de redefinição de senha (pedido pelo próprio usuário ou pelo admin para um
 * coordenador). O modelo "Reset Password" do Supabase monta o link para
 * {{ .RedirectTo }}#/redefinir-senha?token_hash={{ .TokenHash }}&type=recovery.
 */
export const sendPasswordReset = (email: string, redirectTo = appBaseUrl()) =>
  supabase!.auth.resetPasswordForEmail(email, { redirectTo })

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
