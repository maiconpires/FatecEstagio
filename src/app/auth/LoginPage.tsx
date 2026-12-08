import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { appBaseUrl, sendPasswordReset, supabase } from '../../lib/supabaseClient.ts'
import { clearRecoveryLink, getRecoveryLink } from '../../lib/passwordRecovery.ts'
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
    if (!profile || !profile.active) return <Navigate to="/sem-perfil" replace />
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
        <Link to="/esqueci-senha">Esqueci minha senha</Link>
      </p>
      <p className="muted">
        Sem conta ainda? <Link to="/primeiro-acesso">Primeiro acesso</Link>
      </p>
    </form>
  )
}

/**
 * Autenticado sem linha em profiles (e-mail não consta da planilha importada nem de
 * convite de coordenador, T009d) ou com perfil desativado pelo admin (T081).
 */
export function NoProfilePage() {
  const { session, profile, profileError, signOut } = useAuth()
  if (!session) return <Navigate to="/login" replace />
  if (profile?.active) return <Navigate to={homeByRole[profile.role]} replace />
  // Falha ao LER o perfil não é "e-mail não cadastrado": não confundir quem tem conta.
  if (profileError) {
    return (
      <>
        <h1>Não foi possível carregar seu perfil</h1>
        <p>Houve um erro ao consultar seus dados de acesso. Tente de novo em instantes.</p>
        <div className="actions">
          <button type="button" onClick={() => window.location.reload()}>Tentar de novo</button>
          <button type="button" onClick={signOut}>Sair</button>
        </div>
      </>
    )
  }
  if (profile) {
    return (
      <>
        <h1>Acesso desativado</h1>
        <p>
          O acesso de <strong>{session.user.email}</strong> ao sistema foi desativado. Se isso não era
          esperado, procure o administrador do sistema.
        </p>
        <button type="button" onClick={signOut}>Sair</button>
      </>
    )
  }
  return (
    <>
      <h1>Conta sem vínculo</h1>
      <p>
        O e-mail <strong>{session.user.email}</strong> não é o e-mail institucional de nenhum aluno no
        cadastro da Fatec Mococa. O acesso de aluno é só pelo e-mail institucional
        (@aluno.cps.sp.gov.br): saia e faça o primeiro acesso com ele. Se o problema continuar, procure a
        secretaria acadêmica ou a coordenação de estágio.
      </p>
      <p className="muted">
        Coordenador de estágio: o e-mail precisa ser o mesmo do convite feito pelo administrador.
      </p>
      <button type="button" onClick={signOut}>Sair</button>
    </>
  )
}

/**
 * Primeiro acesso do aluno (RN-IMP-04/05) e do coordenador convidado (T081). Qualquer
 * e-mail pode criar conta no Auth, mas só recebe papel — na confirmação do e-mail — se
 * tiver convite de coordenador ou constar como e-mail de um RA importado (trigger
 * handle_new_user).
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
          Aluno: o acesso é só pelo seu e-mail institucional (<strong>@aluno.cps.sp.gov.br</strong>); coordenador: o
          e-mail do convite. Com outro e-mail a conta é criada, mas fica sem acesso ao sistema.
        </p>
        <Link to="/login">Ir para o login</Link>
      </>
    )
  }

  return (
    <form className="login" onSubmit={handleSubmit}>
      <h1>Primeiro acesso</h1>
      <p className="muted">
        Aluno: use seu <strong>e-mail institucional</strong> (@aluno.cps.sp.gov.br) — e-mails pessoais não dão acesso.
        Coordenador: use o e-mail do convite feito pelo administrador.
      </p>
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

/**
 * Pede o e-mail de redefinição de senha (Auth). A resposta é sempre a mesma, exista ou
 * não a conta, para não revelar quais e-mails estão cadastrados.
 */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!supabase) return <Navigate to="/login" replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    const { error } = await sendPasswordReset(email.trim())
    setSubmitting(false)
    // Limite de envios do Auth: único erro que vale mostrar (os demais não dizem nada útil).
    if (error?.status === 429) setError('Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo.')
    else setSent(true)
  }

  if (sent) {
    return (
      <>
        <h1>Confira seu e-mail</h1>
        <p>
          Se <strong>{email.trim()}</strong> tem conta no sistema, enviamos um link para criar uma nova senha. O
          link vale por pouco tempo e só pode ser usado uma vez.
        </p>
        <Link to="/login">Voltar ao login</Link>
      </>
    )
  }

  return (
    <form className="login" onSubmit={handleSubmit}>
      <h1>Esqueci minha senha</h1>
      <p className="muted">Informe o e-mail com que você entra no sistema.</p>
      <label>
        E-mail
        <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={submitting}>
        {submitting ? 'Enviando…' : 'Enviar link'}
      </button>
      <p className="muted">
        <Link to="/login">Voltar ao login</Link>
      </p>
    </form>
  )
}

/**
 * Destino do link do e-mail de redefinição (modelo padrão do Supabase): os tokens de
 * recuperação foram guardados por passwordRecovery.ts ao abrir o app e só viram sessão
 * ao salvar a nova senha.
 */
export function ResetPasswordPage() {
  const navigate = useNavigate()
  const [link] = useState(getRecoveryLink)
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!supabase) return <Navigate to="/login" replace />

  if (!link || 'error' in link) {
    return (
      <>
        <h1>{link ? 'Link vencido ou já usado' : 'Abra o link do e-mail'}</h1>
        <p>
          {link
            ? 'O link de redefinição de senha vale por pouco tempo e só pode ser usado uma vez.'
            : 'Para criar uma nova senha, abra o link que enviamos por e-mail.'}{' '}
          Peça um novo link e abra-o logo que chegar.
        </p>
        <Link to="/esqueci-senha">Pedir um novo link</Link>
      </>
    )
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!link || 'error' in link) return
    setError(null)
    if (password.length < 8) return setError('A senha deve ter pelo menos 8 caracteres.')
    if (password !== password2) return setError('As senhas não conferem.')
    setSubmitting(true)
    const session = await supabase!.auth.setSession(link)
    if (session.error) {
      setSubmitting(false)
      clearRecoveryLink()
      return setError('O link expirou. Peça um novo link de redefinição.')
    }
    const { error } = await supabase!.auth.updateUser({ password })
    setSubmitting(false)
    if (error) {
      return setError(
        error.code === 'same_password'
          ? 'A nova senha precisa ser diferente da anterior.'
          : 'Não foi possível salvar a nova senha. Peça um novo link e tente de novo.',
      )
    }
    clearRecoveryLink()
    navigate('/', { replace: true })
  }

  return (
    <form className="login" onSubmit={handleSubmit}>
      <h1>Nova senha</h1>
      <label>
        Nova senha (mínimo 8 caracteres)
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
        Repita a nova senha
        <input
          type="password"
          autoComplete="new-password"
          required
          value={password2}
          onChange={(e) => setPassword2(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error} <Link to="/esqueci-senha">Pedir novo link</Link>
        </p>
      )}
      <button type="submit" disabled={submitting}>
        {submitting ? 'Salvando…' : 'Salvar nova senha'}
      </button>
    </form>
  )
}
