import { useMemo, useState, type FormEvent } from 'react'
import { publicBaseUrl } from '../guides/guides.ts'
import {
  courseCoverage,
  describeEvent,
  fmtDateTime,
  sortCoordinators,
  statusLabel,
  useAdminEvents,
  useCancelInvitation,
  useCoordinators,
  useCourses,
  useInviteCoordinator,
  useSendPasswordReset,
  useSetCoordinatorActive,
  useUpdateCoordinator,
  type CoordinatorRow,
} from './coordinatorsData.ts'

type Editing = { kind: 'new' } | { kind: 'edit'; row: CoordinatorRow } | null
type Flash = { kind: 'ok' | 'error'; text: string } | null

/**
 * T081: o Administrador define quem coordena cada curso. Cadastro é por convite (o
 * professor cria a própria senha no "Primeiro acesso"), redefinição de senha é por
 * e-mail e, em vez de excluir, desativa — o histórico dos processos continua íntegro.
 */
export function AdminCoordinatorsPage() {
  const coordinators = useCoordinators()
  const courses = useCourses()
  const events = useAdminEvents()
  const [editing, setEditing] = useState<Editing>(null)
  const [flash, setFlash] = useState<Flash>(null)

  const rows = useMemo(() => sortCoordinators(coordinators.data ?? []), [coordinators.data])
  const coverage = useMemo(
    () => courseCoverage(courses.data ?? [], coordinators.data ?? []),
    [courses.data, coordinators.data],
  )
  const uncovered = coverage.filter((c) => c.active.length === 0 && c.student_count > 0)
  const courseNames = useMemo(() => (courses.data ?? []).map((c) => c.course), [courses.data])
  const nameOf = useMemo(() => {
    const m = new Map(rows.filter((r) => r.profile_id).map((r) => [r.profile_id!, r.full_name]))
    return (id: string) => m.get(id)
  }, [rows])

  const loading = coordinators.isPending || courses.isPending
  const loadError = coordinators.error || courses.error

  return (
    <>
      <h1>Coordenadores de estágio</h1>
      <p className="muted">
        Cada curso precisa de ao menos um Coordenador de Estágio ativo: é ele quem analisa os documentos dos alunos do
        curso. Um coordenador pode ter mais de um curso, e um curso pode ter mais de um coordenador (titular e
        substituto).
      </p>

      {loading && <p>Carregando…</p>}
      {loadError && <p role="alert" className="error">Não foi possível carregar os coordenadores.</p>}
      {flash && (
        <p role="status" className={flash.kind === 'ok' ? 'success' : 'error'}>
          {flash.text}
        </p>
      )}

      {courses.data && coordinators.data && (
        <>
          <h2>Cursos</h2>
          {coverage.length === 0 ? (
            <p className="muted">Nenhum curso no cadastro ainda: importe a planilha de alunos primeiro.</p>
          ) : (
            <>
              {uncovered.length > 0 && (
                <p className="notice">
                  {uncovered.length === 1 ? 'Um curso está' : `${uncovered.length} cursos estão`} sem coordenador ativo:
                  os documentos desses alunos não têm quem analise.
                </p>
              )}
              <table>
                <thead>
                  <tr>
                    <th>Curso</th>
                    <th>Alunos</th>
                    <th>Coordenador(es)</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.map((c) => (
                    <tr key={c.course}>
                      <td>{c.course}</td>
                      <td>{c.student_count}</td>
                      <td>
                        {c.active.length > 0 ? c.active.join(', ') : <span className="error">Sem coordenador ativo</span>}
                        {c.invited.length > 0 && (
                          <span className="muted small"> · convite pendente: {c.invited.join(', ')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <h2>Coordenadores</h2>
          {editing === null && (
            <p>
              <button type="button" className="primary" onClick={() => (setEditing({ kind: 'new' }), setFlash(null))}>
                Convidar coordenador
              </button>
            </p>
          )}
          {editing && (
            <CoordinatorForm
              key={editing.kind === 'edit' ? editing.row.email : 'new'}
              editing={editing}
              courseNames={courseNames}
              onDone={(text) => {
                setEditing(null)
                if (text) setFlash({ kind: 'ok', text })
              }}
            />
          )}

          {rows.length === 0 ? (
            <p className="muted">Nenhum coordenador cadastrado.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>E-mail</th>
                  <th>Curso(s)</th>
                  <th>Situação</th>
                  <th>Último acesso</th>
                  <th>
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <CoordinatorLine
                    key={r.email}
                    row={r}
                    disabled={editing !== null}
                    onEdit={() => (setEditing({ kind: 'edit', row: r }), setFlash(null))}
                    onFlash={setFlash}
                  />
                ))}
              </tbody>
            </table>
          )}

          <h2>Últimas alterações</h2>
          {events.error && <p role="alert" className="error">Não foi possível carregar o registro.</p>}
          {events.data && events.data.length === 0 && <p className="muted">Nenhuma alteração registrada.</p>}
          {events.data && events.data.length > 0 && (
            <ul className="small">
              {events.data.map((e) => (
                <li key={e.id}>
                  <span className="muted">{fmtDateTime(e.created_at)}</span> — {describeEvent(e, nameOf)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}

function CoordinatorLine({
  row: r,
  disabled,
  onEdit,
  onFlash,
}: {
  row: CoordinatorRow
  disabled: boolean
  onEdit: () => void
  onFlash: (f: Flash) => void
}) {
  const [confirming, setConfirming] = useState<'deactivate' | 'cancel' | null>(null)
  const setActive = useSetCoordinatorActive()
  const cancel = useCancelInvitation()
  const reset = useSendPasswordReset()
  const busy = disabled || setActive.isPending || cancel.isPending || reset.isPending

  const run = async (action: () => Promise<unknown>, ok: string) => {
    setConfirming(null)
    try {
      await action()
      onFlash({ kind: 'ok', text: ok })
    } catch (e) {
      onFlash({ kind: 'error', text: (e as Error).message })
    }
  }

  return (
    <tr className={r.status === 'inactive' ? 'muted' : undefined}>
      <td>{r.full_name}</td>
      <td>{r.email}</td>
      <td>{r.courses.join(', ')}</td>
      <td>
        {statusLabel(r)}
        {r.status !== 'active' && <span className="muted small"> desde {fmtDateTime(r.since)}</span>}
      </td>
      <td>{fmtDateTime(r.last_sign_in_at)}</td>
      <td>
        {confirming ? (
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                confirming === 'deactivate'
                  ? run(
                      () => setActive.mutateAsync({ profile_id: r.profile_id!, active: false }),
                      `${r.full_name} foi desativado e não acessa mais o sistema.`,
                    )
                  : run(() => cancel.mutateAsync(r.email), `Convite para ${r.email} cancelado.`)
              }
            >
              {confirming === 'deactivate' ? 'Confirmar desativação' : 'Confirmar cancelamento'}
            </button>
            <button type="button" onClick={() => setConfirming(null)}>
              Voltar
            </button>
          </div>
        ) : (
          <div className="actions">
            {r.status !== 'inactive' && (
              <button type="button" disabled={busy} onClick={onEdit}>
                {r.status === 'invited' ? 'Editar convite' : 'Editar'}
              </button>
            )}
            {r.status === 'active' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(
                    () => reset.mutateAsync(r.profile_id!),
                    `Link de redefinição de senha enviado para ${r.email}. Ele vale por pouco tempo e só uma vez.`,
                  )
                }
              >
                {reset.isPending ? 'Enviando…' : 'Redefinir senha'}
              </button>
            )}
            {r.status === 'active' && (
              <button type="button" disabled={busy} onClick={() => setConfirming('deactivate')}>
                Desativar
              </button>
            )}
            {r.status === 'inactive' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(
                    () => setActive.mutateAsync({ profile_id: r.profile_id!, active: true }),
                    `${r.full_name} foi reativado.`,
                  )
                }
              >
                Reativar
              </button>
            )}
            {r.status === 'invited' && (
              <button type="button" disabled={busy} onClick={() => setConfirming('cancel')}>
                Cancelar convite
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  )
}

/** Convite novo ou edição de nome/curso(s). O e-mail de quem já tem conta não muda aqui. */
function CoordinatorForm({
  editing,
  courseNames,
  onDone,
}: {
  editing: NonNullable<Editing>
  courseNames: string[]
  onDone: (message: string | null) => void
}) {
  const current = editing.kind === 'edit' ? editing.row : null
  const [email, setEmail] = useState(current?.email ?? '')
  const [name, setName] = useState(current?.full_name ?? '')
  const [selected, setSelected] = useState<string[]>(current?.courses ?? [])
  const [error, setError] = useState<string | null>(null)
  const invite = useInviteCoordinator()
  const update = useUpdateCoordinator()
  const pending = invite.isPending || update.isPending
  // Curso já atribuído que saiu do cadastro continua visível para poder ser desmarcado.
  const options = useMemo(() => [...new Set([...courseNames, ...selected])].sort(), [courseNames, selected])

  const toggle = (c: string) => setSelected((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]))

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (selected.length === 0) return setError('Escolha ao menos um curso.')
    try {
      if (current?.profile_id) {
        await update.mutateAsync({ profile_id: current.profile_id, full_name: name, courses: selected })
        onDone(`Cadastro de ${name.trim()} atualizado.`)
        return
      }
      const result = await invite.mutateAsync({ email, full_name: name, courses: selected })
      const mail = email.trim().toLowerCase()
      onDone(
        result === 'linked'
          ? `${mail} já tinha conta confirmada e virou coordenador agora. Ele já pode entrar no sistema.`
          : result === 'updated'
            ? `Convite para ${mail} atualizado.`
            : `Convite registrado. Avise ${mail}: entrar em ${publicBaseUrl()}, clicar em “Primeiro acesso” e criar a senha com este e-mail. Depois de confirmar o e-mail, ele já entra como coordenador.`,
      )
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form className="form card" onSubmit={handleSubmit}>
      <h2>
        {editing.kind === 'new' ? 'Convidar coordenador' : current?.status === 'invited' ? 'Editar convite' : 'Editar coordenador'}
      </h2>
      <label>
        E-mail
        <input
          type="email"
          required
          autoComplete="off"
          value={email}
          readOnly={editing.kind === 'edit'}
          onChange={(e) => setEmail(e.target.value)}
        />
        {editing.kind === 'edit' && (
          <span className="muted small">
            O e-mail não muda aqui. Para trocar, {current?.status === 'invited' ? 'cancele o convite' : 'desative este cadastro'}{' '}
            e convide o novo e-mail.
          </span>
        )}
      </label>
      <label>
        Nome completo
        <input type="text" required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <fieldset>
        <legend>Curso(s)</legend>
        {options.length === 0 && <p className="muted">Importe a planilha de alunos para os cursos aparecerem aqui.</p>}
        {options.map((c) => (
          <label key={c} className="choice">
            <input type="checkbox" checked={selected.includes(c)} onChange={() => toggle(c)} />
            <span>{c}</span>
          </label>
        ))}
      </fieldset>
      {editing.kind === 'new' && (
        <p className="muted small">
          O professor cria a própria senha pelo “Primeiro acesso”, com este e-mail. Você não define nem vê a senha de
          ninguém.
        </p>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={pending}>
          {pending ? 'Salvando…' : editing.kind === 'new' ? 'Registrar convite' : 'Salvar'}
        </button>
        <button type="button" onClick={() => onDone(null)} disabled={pending}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
