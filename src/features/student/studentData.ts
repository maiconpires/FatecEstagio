import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { supabase } from '../../lib/supabaseClient.ts'

export type RosterEntry = {
  ra: string
  full_name: string
  social_name: string | null
  cpf: string | null
  rg: string | null
  /** AAAA-MM-DD */
  birth_date: string | null
  nationality: string | null
  birthplace: string | null
  sex: string | null
  email_institutional: string | null
  email1: string | null
  email2: string | null
  phone1: string | null
  phone2: string | null
  course: string | null
  semester: string | null
}

/** Dados importados pelo Administrador — somente leitura para o aluno (RLS). */
export function useOwnRoster(ra: string | null | undefined) {
  return useQuery({
    queryKey: ['roster', ra],
    enabled: !!ra,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('student_roster')
        .select(
          'ra, full_name, social_name, cpf, rg, birth_date, nationality, birthplace, sex, email_institutional, email1, email2, phone1, phone2, course, semester',
        )
        .eq('ra', ra!)
        .single()
      if (error) throw error
      return data as RosterEntry
    },
  })
}

const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const
export { UFS }

const optional = z.string().trim()

/**
 * RN-IMP-07. Campos opcionais aqui: a obrigatoriedade de endereço é checada por
 * documento, no momento da geração (ex.: TCE exige endereço completo).
 * Espelha os CHECKs de student_profile_details.
 */
export const profileDetailsSchema = z.object({
  address_street: optional,
  address_district: optional,
  address_city: optional,
  address_state: z.union([z.literal(''), z.enum(UFS)]),
  address_zip: optional.refine((v) => v === '' || /^\d{5}-?\d{3}$/.test(v), 'CEP no formato 00000-000'),
  preferred_phone: optional.refine((v) => v === '' || /^\(\d{2}\) \d{4,5}-\d{4}$/.test(v), 'Telefone no formato (19) 99999-0000'),
  preferred_email: optional.refine((v) => v === '' || z.email().safeParse(v).success, 'E-mail inválido'),
})

export type ProfileDetailsForm = z.infer<typeof profileDetailsSchema>

export const emptyDetails: ProfileDetailsForm = {
  address_street: '',
  address_district: '',
  address_city: '',
  address_state: '',
  address_zip: '',
  preferred_phone: '',
  preferred_email: '',
}

export function useProfileDetails(profileId: string) {
  return useQuery({
    queryKey: ['profile-details', profileId],
    queryFn: async (): Promise<ProfileDetailsForm> => {
      const { data, error } = await supabase!
        .from('student_profile_details')
        .select(Object.keys(emptyDetails).join(', '))
        .eq('profile_id', profileId)
        .maybeSingle()
      if (error) throw error
      if (!data) return emptyDetails
      const row = data as unknown as Record<keyof ProfileDetailsForm, string | null>
      return Object.fromEntries(
        Object.keys(emptyDetails).map((k) => [k, row[k as keyof ProfileDetailsForm] ?? '']),
      ) as ProfileDetailsForm
    },
  })
}

export async function saveProfileDetails(profileId: string, form: ProfileDetailsForm) {
  const row = Object.fromEntries(
    Object.entries(form).map(([k, v]) => [k, v === '' ? null : v]),
  )
  const { error } = await supabase!
    .from('student_profile_details')
    .upsert({ profile_id: profileId, ...row })
  if (error) throw error
}
