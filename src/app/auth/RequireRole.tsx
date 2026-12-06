import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import type { AppRole } from '../../lib/supabaseClient.ts'
import { homeByRole, useAuth } from './authContext.ts'

/** Guarda de rota por profiles.role. A barreira real é a RLS no banco. */
export function RequireRole({ role, children }: { role: AppRole; children: ReactNode }) {
  const { session, profile, loading, profileError } = useAuth()
  const location = useLocation()

  if (loading) return <p>Carregando…</p>
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (profileError) return <p role="alert">Não foi possível carregar seu perfil. Tente novamente.</p>
  if (!profile || !profile.active) return <Navigate to="/sem-perfil" replace />
  if (profile.role !== role) return <Navigate to={homeByRole[profile.role]} replace />
  return children
}
