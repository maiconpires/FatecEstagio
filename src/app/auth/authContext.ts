import { createContext, useContext } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { AppRole, Profile } from '../../lib/supabaseClient.ts'

export type AuthState = {
  session: Session | null
  profile: Profile | null
  loading: boolean
  profileError: Error | null
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>')
  return ctx
}

export const homeByRole: Record<AppRole, string> = {
  student: '/aluno',
  internship_coordinator: '/coordenador',
  admin: '/admin',
}
