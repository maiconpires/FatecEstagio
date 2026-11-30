import { NavLink, Outlet } from 'react-router'
import { homeByRole, useAuth } from './auth/authContext.ts'

const roleLabel = {
  student: 'Aluno',
  internship_coordinator: 'Coordenador de Estágio',
  admin: 'Administrador',
} as const

export function Layout() {
  const { session, profile, signOut } = useAuth()
  return (
    <div className="layout">
      <header>
        <strong>Estágio Fatec Mococa</strong>
        <nav>
          {profile && (
            <NavLink to={homeByRole[profile.role]} end>
              {roleLabel[profile.role]}
            </NavLink>
          )}
          {profile?.role === 'student' && <NavLink to="/aluno/dados">Meus dados</NavLink>}
          {profile?.role === 'internship_coordinator' && <NavLink to="/coordenador/processos">Processos</NavLink>}
          <NavLink to="/orientacoes">Orientações</NavLink>
        </nav>
        {session && (
          <div className="user">
            <span>{session.user.email}</span>
            <button type="button" onClick={signOut}>Sair</button>
          </div>
        )}
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  )
}
