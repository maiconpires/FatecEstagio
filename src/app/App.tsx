import { lazy, Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router'
import { Layout } from './Layout.tsx'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { homeByRole, useAuth } from './auth/authContext.ts'
import { ForgotPasswordPage, LoginPage, NoProfilePage, ResetPasswordPage, SignUpPage } from './auth/LoginPage.tsx'
import { StudentDetailsPage, StudentHome } from '../features/student/StudentPages.tsx'
import { CoordinatorStudentsPage } from '../features/coordinator/CoordinatorStudentsPage.tsx'
import { CoordinatorProcessesPage } from '../features/coordinator/CoordinatorProcessesPage.tsx'
import { CoordinatorCasePage } from '../features/coordinator/CoordinatorCasePage.tsx'
import { NewCasePage } from '../features/cases/NewCasePage.tsx'
import { CasePage } from '../features/cases/CasePage.tsx'
import { TcePage } from '../features/tce/TcePage.tsx'
import { TceReviewPage } from '../features/tce/TceReviewPage.tsx'
import { PaePage } from '../features/pae/PaePage.tsx'
import { PaeReviewPage } from '../features/pae/PaeReviewPage.tsx'
import { PartialReportPage } from '../features/reports/PartialReportPage.tsx'
import { PartialReportReviewPage } from '../features/reports/PartialReportReviewPage.tsx'
import { FinalReportPage } from '../features/reports/FinalReportPage.tsx'
import { FinalReportReviewPage } from '../features/reports/FinalReportReviewPage.tsx'
import { AmendmentPage } from '../features/tceChanges/AmendmentPage.tsx'
import { TerminationPage } from '../features/tceChanges/TerminationPage.tsx'
import { AmendmentReviewPage, TerminationReviewPage } from '../features/tceChanges/ChangeReviewPages.tsx'
import { EquivalencePage } from '../features/equivalence/EquivalencePage.tsx'
import { EquivalenceReviewPage } from '../features/equivalence/EquivalenceReviewPage.tsx'
import { RequireRole } from './auth/RequireRole.tsx'
import { GuideIndexPage, GuidePage } from '../features/guides/GuidePages.tsx'

const queryClient = new QueryClient()

// SheetJS é pesado e só o Administrador usa: carregado sob demanda.
const AdminImportPage = lazy(() =>
  import('../features/roster-import/AdminImportPage.tsx').then((m) => ({ default: m.AdminImportPage })),
)
const AdminCoordinatorsPage = lazy(() =>
  import('../features/admin-users/AdminCoordinatorsPage.tsx').then((m) => ({ default: m.AdminCoordinatorsPage })),
)

// HashRouter: GitHub Pages não faz rewrite de rotas de SPA (plan.md §6).
export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <HashRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="primeiro-acesso" element={<SignUpPage />} />
              <Route path="sem-perfil" element={<NoProfilePage />} />
              <Route path="esqueci-senha" element={<ForgotPasswordPage />} />
              <Route path="redefinir-senha" element={<ResetPasswordPage />} />
              {/* Orientações: públicas, sem login, para o coordenador enviar por link. */}
              <Route path="orientacoes" element={<GuideIndexPage />} />
              <Route path="orientacoes/:slug" element={<GuidePage />} />
              <Route
                path="aluno"
                element={
                  <RequireRole role="student">
                    <Outlet />
                  </RequireRole>
                }
              >
                <Route index element={<StudentHome />} />
                <Route path="dados" element={<StudentDetailsPage />} />
                <Route path="processos/novo" element={<NewCasePage />} />
                <Route path="processos/:id" element={<CasePage />} />
                <Route path="processos/:id/tce" element={<TcePage />} />
                <Route path="processos/:id/pae" element={<PaePage />} />
                <Route path="processos/:id/relatorios/:reportId" element={<PartialReportPage />} />
                <Route path="processos/:id/relatorio-final" element={<FinalReportPage />} />
                <Route path="processos/:id/aditivos/:amendmentId" element={<AmendmentPage />} />
                <Route path="processos/:id/rescisao" element={<TerminationPage />} />
                <Route path="processos/:id/equivalencia" element={<EquivalencePage />} />
              </Route>
              <Route
                path="coordenador"
                element={
                  <RequireRole role="internship_coordinator">
                    <Outlet />
                  </RequireRole>
                }
              >
                <Route index element={<CoordinatorStudentsPage />} />
                <Route path="processos" element={<CoordinatorProcessesPage />} />
                <Route path="processos/:id" element={<CoordinatorCasePage />} />
                <Route path="processos/:id/tce" element={<TceReviewPage />} />
                <Route path="processos/:id/pae" element={<PaeReviewPage />} />
                <Route path="processos/:id/relatorios/:reportId" element={<PartialReportReviewPage />} />
                <Route path="processos/:id/relatorio-final" element={<FinalReportReviewPage />} />
                <Route path="processos/:id/aditivos/:amendmentId" element={<AmendmentReviewPage />} />
                <Route path="processos/:id/rescisao" element={<TerminationReviewPage />} />
                <Route path="processos/:id/equivalencia" element={<EquivalenceReviewPage />} />
              </Route>
              <Route
                path="admin"
                element={
                  <RequireRole role="admin">
                    <Suspense fallback={<p>Carregando…</p>}>
                      <Outlet />
                    </Suspense>
                  </RequireRole>
                }
              >
                <Route index element={<AdminImportPage />} />
                <Route path="coordenadores" element={<AdminCoordinatorsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}

function Home() {
  const { session, profile, loading } = useAuth()
  if (loading) return <p>Carregando…</p>
  if (!session) return <Navigate to="/login" replace />
  if (!profile || !profile.active) return <Navigate to="/sem-perfil" replace />
  return <Navigate to={homeByRole[profile.role]} replace />
}
