import { Link } from 'react-router'
import { ANNEX_LABEL, CASE_STATUS_LABEL, MODALITY_LABEL, annexFor } from './annex.ts'
import { useMyCases } from './casesData.ts'

/** Lista de processos na Área do Aluno, com o atalho para abrir um novo. */
export function MyCasesSection() {
  const cases = useMyCases()

  return (
    <section className="card">
      <h2>Meus processos de estágio</h2>
      {cases.isPending && <p>Carregando…</p>}
      {cases.error && <p role="alert" className="error">Não foi possível carregar seus processos.</p>}
      {cases.data && cases.data.length === 0 && (
        <p className="muted">Você ainda não abriu nenhum processo.</p>
      )}
      {cases.data && cases.data.length > 0 && (
        <ul className="case-list">
          {cases.data.map((c) => {
            const annex = c.tce?.annex_type ?? annexFor(c.is_mandatory, c.is_paid)
            return (
              <li key={c.id}>
                <Link to={`/aluno/processos/${c.id}`}>
                  <strong>{MODALITY_LABEL[c.modality]}</strong>
                  <span className="muted small">
                    {CASE_STATUS_LABEL[c.status]} · criado em {new Date(c.created_at).toLocaleDateString('pt-BR')}
                    {annex && <> · {ANNEX_LABEL[annex].split(' — ')[0]}</>}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      <Link className="button-link" to="/aluno/processos/novo">
        Abrir novo processo
      </Link>
    </section>
  )
}
