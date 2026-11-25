import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { appBaseUrl, supabase } from '../../lib/supabaseClient.ts'
import { homeByRole, useAuth } from './authContext.ts'

export function LoginPage() {
  const { session, profile, loading } = useAuth()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!supabase) {
    return (
      <p role="alert">
        Sistema sem configuração do Supabase (variáveis <code>VITE_SUPABASE_URL</code> e{' '}
        <code>VITE_SUPABASE_ANON_KEY</code>).
      </p>
    )
  }

  if (!loading && session) {
    if (!profile) return <Navigate to="/sem-perfil" replace />
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from ?? homeByRole[profile.role]} replace />
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password })
    setSubmitting(false)
    if (error) setError('E-mail ou senha incorretos.')
  }

  return (
    <form className="login" onSubmit={handleSubmit}>
      <h1>Entrar</h1>
      <label>
        E-mail
        <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Senha
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={submitting}>
        {submitting ? 'Entrando…' : 'Entrar'}
      </button>
      <p className="muted">
        Aluno sem conta ainda? <Link to="/primeiro-acesso">Primeiro acesso</Link>
      </p>
    </form>
  )
}

/** Autenticado sem linha em profiles: e-mail não consta da planilha importada (T009d). */
export function NoProfilePage() {
  const { session, profile, signOut } = useAuth()
  if (!session) return <Navigate to="/login" replace />
  if (profile) return <Navigate to={homeByRole[profile.role]} replace />
  return (
    <>
      <h1>Conta sem vínculo</h1>
      <p>
        O e-mail <strong>{session.user.email}</strong> não foi encontrado no cadastro de alunos da Fatec
        Mococa. Procure a secretaria acadêmica ou a coordenação de estágio para conferir o e-mail
        registrado.
      </p>
      <button type="button" onClick={signOut}>Sair</button>
    </>
  )
}

/**
 * Primeiro acesso do aluno (RN-IMP-04/05). Qualquer e-mail pode criar conta no Auth,
 * mas só recebe papel de aluno — na confirmação do e-mail — se constar como
 * Email1/Email2 de um RA importado (trigger handle_new_user).
 */
export function SignUpPage() {
  const { session } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  if (!supabase) return <Navigate to="/login" replace />
  if (session) return <Navigate to="/" replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < 8) return setError('A senha deve ter pelo menos 8 caracteres.')
    if (password !== password2) return setError('As senhas não conferem.')
    setSubmitting(true)
    const { error } = await supabase!.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: appBaseUrl() },
    })
    setSubmitting(false)
    if (error) setError('Não foi possível criar a conta. Confira o e-mail e tente novamente.')
    else setSent(true)
  }

  if (sent) {
    return (
      <>
        <h1>Confirme seu e-mail</h1>
        <p>
          Enviamos um link de confirmação para <strong>{email.trim()}</strong>. Abra o link para ativar a
          conta e depois entre com seu e-mail e senha.
        </p>
        <p className="muted">
          Use o mesmo e-mail cadastrado na secretaria da Fatec (Email1 ou Email2). Com outro e-mail a conta é
          criada, mas fica sem acesso ao sistema.
        </p>
        <Link to="/login">Ir para o login</Link>
      </>
    )
  }

  return (
    <form className="login" onSubmit={handleSubmit}>
      <h1>Primeiro acesso</h1>
      <p className="muted">Use o e-mail que você informou à secretaria da Fatec.</p>
      <label>
        E-mail
        <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Senha (mínimo 8 caracteres)
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <label>
        Repita a senha
        <input
          type="password"
          autoComplete="new-password"
          required
          value={password2}
          onChange={(e) => setPassword2(e.target.value)}
        />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={submitting}>
        {submitting ? 'Enviando…' : 'Criar conta'}
      </button>
      <p className="muted">
        Já tem conta? <Link to="/login">Entrar</Link>
      </p>
    </form>
  )
}
