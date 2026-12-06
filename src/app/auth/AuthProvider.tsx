import { useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, type Profile } from '../../lib/supabaseClient.ts'
import { AuthContext } from './authContext.ts'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoading, setSessionLoading] = useState(supabase !== null)
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      if (!newSession) queryClient.removeQueries({ queryKey: ['profile'] })
    })
    return () => data.subscription.unsubscribe()
  }, [queryClient])

  const userId = session?.user.id
  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    enabled: !!supabase && !!userId,
    queryFn: async (): Promise<Profile | null> => {
      const { data, error } = await supabase!
        .from('profiles')
        // coordinator_courses tem duas FKs para profiles (profile_id e assigned_by): sem
        // o nome da FK o PostgREST recusa o embed como ambíguo (HTTP 300).
        .select('id, role, ra, full_name, active, coordinator_courses!coordinator_courses_profile_id_fkey(course)')
        .eq('id', userId!)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const { coordinator_courses, ...rest } = data as Omit<Profile, 'courses'> & {
        coordinator_courses: { course: string }[] | null
      }
      return { ...rest, courses: (coordinator_courses ?? []).map((c) => c.course).sort() }
    },
  })

  return (
    <AuthContext.Provider
      value={{
        session,
        // Autenticado sem linha em profiles = e-mail não vinculado (plan.md §5.2).
        profile: profileQuery.data ?? null,
        loading: sessionLoading || (!!userId && profileQuery.isPending),
        profileError: profileQuery.error,
        signOut: async () => {
          await supabase?.auth.signOut()
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
