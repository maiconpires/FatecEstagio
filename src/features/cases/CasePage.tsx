import { Link, useParams } from 'react-router'
import { ANNEX_LABEL, CASE_STATUS_LABEL, MODALITY_LABEL, TAX_ID_LABEL, annexFor } from './annex.ts'
import { useCase } from './casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import { PartialReportsSection } from '../reports/PartialReportsSection.tsx'
import { TceChangesSection } from '../tceChanges/TceChangesSection.tsx'
import { EvaluationPanel } from '../reports/EvaluationPanel.tsx'
import { TCE_STATUS_LABEL, fmtDate, type TceStatus } from '../tce/tceData.ts'
import { PAE_STATUS_LABEL } from '../pae/paeData.ts'
import type { PaeStatus } from '../pae/paeDocument.ts'

/** Resumo do processo do aluno: TCE e PAE (os demais passos entram nas próximas tarefas). */
export function CasePage() {
  const { id } = useParams()
  const kase = useCase(id)

  if (kase.isPending) return <p>Carregando…</p>
  if (kase.error) return <p role="alert" className="error">Não foi possível carregar o processo.</p>
  if (!kase.data) return <p>Processo não encontrado.</p>

  const c = kase.data
  const annex = c.tce?.annex_type ?? annexFor(c.is_mandatory, c.is_paid)

  return (
    <>
      <h1>{MODALITY_LABEL[c.modality]}</h1>
      <p className="muted">
        Criado em {new Date(c.created_at).toLocaleDateString('pt-BR')} · {CASE_STATUS_LABEL[c.status]}
        {c.status === 'terminated_early' && ' (rescisão assinada)'}
        {c.valid_start_date && <> · início válido para a carga horária: {fmtDate(c.valid_start_date)}</>}
      </p>

      {c.modality === 'conventional' && (
        <section className="card">
          <h2>Termo de Compromisso de Estágio (TCE)</h2>
          <dl className="fields">
            <dt>Obrigatório</dt>
            <dd>{c.is_mandatory ? 'Sim' : 'Não'}</dd>
            <dt>Remunerado</dt>
            <dd>{c.is_paid ? 'Sim' : 'Não'}</dd>
            {c.is_pcd_exception && (
              <>
                <dt>Exceção PCD</dt>
                <dd>Sim (duração acima de 2 anos permitida)</dd>
              </>
            )}
            <dt>Modelo</dt>
            <dd>{annex ? ANNEX_LABEL[annex] : '—'}</dd>
            {c.tce && (
              <>
                <dt>Concedente</dt>
                <dd>{TAX_ID_LABEL[c.tce.company_tax_id_type]}</dd>
                <dt>Situação</dt>
                <dd>{TCE_STATUS_LABEL[c.tce.status as TceStatus]}</dd>
              </>
            )}
          </dl>
          <p>
            <Link className="button-link" to={`/aluno/processos/${c.id}/tce`}>
              {c.tce ? 'Ver / editar o TCE' : 'Preencher o TCE'}
            </Link>
          </p>
          <p className="muted small">
            Concedente, representante legal, jornada, vigência{c.is_paid ? ', bolsa' : ''} e apólice de seguro.
          </p>
        </section>
      )}

      {c.modality === 'conventional' && (
        <section className="card">
          <h2>Plano de Atividades de Estágio (PAE)</h2>
          {c.pae && (
            <p>
              Situação: <strong>{PAE_STATUS_LABEL[c.pae.status as PaeStatus]}</strong>
            </p>
          )}
          {c.tce || c.pae ? (
            <p>
              <Link className="button-link" to={`/aluno/processos/${c.id}/pae`}>
                {c.pae ? 'Ver / editar o PAE' : 'Preencher o PAE'}
              </Link>
            </p>
          ) : (
            <p className="muted small">Fica disponível depois que você salvar o TCE.</p>
          )}
          <p className="muted small">
            Supervisor, departamento e cronograma de atividades. A contagem oficial do estágio começa com o PAE aprovado
            e o TCE assinado (RN-PAE-01).
          </p>
        </section>
      )}

      {c.modality === 'equivalence' && (
        <section className="card">
          <h2>Pedido de equivalência</h2>
          <p className="muted small">
            Próximo passo: informar o tipo de vínculo e enviar os comprovantes. Essa etapa está em construção.
          </p>
        </section>
      )}

      {c.modality === 'conventional' && <TceChangesSection kase={c} />}
      {c.modality === 'conventional' && <PartialReportsSection kase={c} />}
      {c.modality === 'conventional' && c.valid_start_date && <EvaluationPanel kase={c} role="student" />}

      <CaseDocuments caseId={c.id} canUpload={caseAcceptsDocuments(c.status)} />

      <p>
        <Link to="/aluno">Voltar</Link>
      </p>
    </>
  )
}
