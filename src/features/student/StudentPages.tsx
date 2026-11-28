import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useAuth } from '../../app/auth/authContext.ts'
import { useStudentPhotoUrl } from '../../lib/studentPhotos.ts'
import { MyCasesSection } from '../cases/MyCasesSection.tsx'
import { maskCep, maskPhone, withMask, withUpper } from '../../lib/masks.ts'
import {
  UFS,
  emptyDetails,
  profileDetailsSchema,
  saveProfileDetails,
  useOwnRoster,
  useProfileDetails,
  type ProfileDetailsForm,
} from './studentData.ts'

export function StudentHome() {
  const { profile } = useAuth()
  const roster = useOwnRoster(profile?.ra)
  const photo = useStudentPhotoUrl(profile?.ra)

  return (
    <>
      <h1>Área do Aluno</h1>
      <MyCasesSection />
      {roster.isPending && <p>Carregando…</p>}
      {roster.error && <p role="alert" className="error">Não foi possível carregar seus dados.</p>}
      {roster.data && (
        <section className="card">
          <h2>Dados acadêmicos</h2>
          {photo.data && (
            <img src={photo.data} alt="Sua foto no cadastro acadêmico" width={96} style={{ borderRadius: 8 }} />
          )}
          <dl className="fields">
            <dt>Nome</dt><dd>{roster.data.full_name}</dd>
            {roster.data.social_name && (<><dt>Nome social</dt><dd>{roster.data.social_name}</dd></>)}
            <dt>RA</dt><dd>{roster.data.ra}</dd>
            <dt>Curso</dt><dd>{roster.data.course ?? '—'}</dd>
            <dt>Semestre/Período</dt><dd>{roster.data.semester ?? '—'}</dd>
            <dt>CPF</dt><dd>{roster.data.cpf ?? '—'}</dd>
            <dt>RG/RNE</dt><dd>{roster.data.rg ?? '—'}</dd>
            <dt>Nascimento</dt>
            <dd>{roster.data.birth_date ? roster.data.birth_date.split('-').reverse().join('/') : '—'}</dd>
            <dt>Nacionalidade</dt><dd>{roster.data.nationality ?? '—'}</dd>
            <dt>Naturalidade</dt><dd>{roster.data.birthplace ?? '—'}</dd>
            <dt>Sexo</dt><dd>{roster.data.sex ?? '—'}</dd>
            <dt>E-mail institucional</dt><dd>{roster.data.email_institutional ?? '—'}</dd>
            <dt>E-mails pessoais</dt>
            <dd>{[roster.data.email1, roster.data.email2].filter(Boolean).join(', ') || '—'}</dd>
            <dt>Telefones</dt><dd>{[roster.data.phone1, roster.data.phone2].filter(Boolean).join(', ') || '—'}</dd>
          </dl>
          <p className="muted">
            Estes dados vêm do cadastro acadêmico da Fatec. Se algo estiver errado, procure a secretaria.
          </p>
        </section>
      )}
      <p>
        <Link to="/aluno/dados">Endereço e contatos complementares</Link>
      </p>
    </>
  )
}

/** T009c / RN-IMP-07: endereço e contatos preferenciais, reaproveitados nos documentos. */
export function StudentDetailsPage() {
  const { profile } = useAuth()
  const profileId = profile!.id
  const details = useProfileDetails(profileId)
  const queryClient = useQueryClient()

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileDetailsForm>({
    resolver: zodResolver(profileDetailsSchema),
    defaultValues: emptyDetails,
    mode: 'onTouched',
  })

  useEffect(() => {
    if (details.data) reset(details.data)
  }, [details.data, reset])

  const save = useMutation({
    mutationFn: (form: ProfileDetailsForm) => saveProfileDetails(profileId, form),
    onSuccess: (_d, form) => {
      queryClient.setQueryData(['profile-details', profileId], form)
      reset(form)
    },
  })

  if (details.isPending) return <p>Carregando…</p>
  if (details.error) return <p role="alert" className="error">Não foi possível carregar seus dados.</p>

  return (
    <form className="form" onSubmit={handleSubmit((f) => save.mutate(f))}>
      <h1>Endereço e contatos</h1>
      <p className="muted">
        Usados para preencher os documentos de estágio. Alterações aqui não mudam documentos já gerados.
      </p>

      <fieldset>
        <legend>Endereço</legend>
        <label>
          Logradouro e número
          <input {...withUpper(register('address_street'))} autoComplete="street-address" />
        </label>
        <label>
          Bairro
          <input {...withUpper(register('address_district'))} />
        </label>
        <div className="row">
          <label className="grow">
            Cidade
            <input {...withUpper(register('address_city'))} autoComplete="address-level2" />
          </label>
          <label>
            UF
            <select {...register('address_state')}>
              <option value="">—</option>
              {UFS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
            </select>
          </label>
          <label>
            CEP
            <input {...withMask(register('address_zip'), maskCep)} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" />
          </label>
        </div>
        {errors.address_zip && <p className="error">{errors.address_zip.message}</p>}
      </fieldset>

      <fieldset>
        <legend>Contato preferencial (opcional)</legend>
        <p className="muted">Preencha só se quiser usar nos documentos um contato diferente do cadastro acadêmico.</p>
        <label>
          Telefone
          <input {...withMask(register('preferred_phone'), maskPhone)} type="tel" autoComplete="tel" placeholder="(19) 99999-0000" />
        </label>
        <label>
          E-mail
          <input {...register('preferred_email')} type="email" autoComplete="email" />
        </label>
        {errors.preferred_phone && <p className="error">{errors.preferred_phone.message}</p>}
        {errors.preferred_email && <p className="error">{errors.preferred_email.message}</p>}
      </fieldset>

      {save.error && <p role="alert" className="error">Não foi possível salvar. Tente novamente.</p>}
      {save.isSuccess && !isDirty && <p className="success">Dados salvos.</p>}
      <div className="actions">
        <button type="submit" disabled={save.isPending || !isDirty}>
          {save.isPending ? 'Salvando…' : 'Salvar'}
        </button>
        <Link to="/aluno">Voltar</Link>
      </div>
    </form>
  )
}
