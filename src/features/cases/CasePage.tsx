import { Link, useParams } from 'react-router'
import { ANNEX_LABEL, CASE_STATUS_LABEL, MODALITY_LABEL, TAX_ID_LABEL, annexFor } from './annex.ts'
import { useCase } from './casesData.ts'
import { CaseDocuments } from '../documents/CaseDocuments.tsx'
import { DeliveryGuide } from '../guides/DeliveryGuide.tsx'
import { caseAcceptsDocuments } from '../documents/documentsData.ts'
import { PartialReportsSection } from '../reports/PartialReportsSection.tsx'
import { TceChangesSection } from '../tceChanges/TceChangesSection.tsx'
import { EvaluationPanel } from '../reports/EvaluationPanel.tsx'
import { TCE_STATUS_LABEL, fmtDate, type TceStatus } from '../tce/tceData.ts'
import { PAE_STATUS_LABEL } from '../pae/paeData.ts'
import { DECISION_LABEL, EQUIVALENCE_STATUS_LABEL, EQ_UPLOAD_KINDS } from '../equivalence/equivalenceData.ts'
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

      {c.modality === 'conventional' && (c.tce?.status === 'approved' || c.pae?.status === 'approved') && (
        <DeliveryGuide
          caseId={c.id}
          tce={c.tce?.status === 'approved'}
          pae={c.pae?.status === 'approved'}
          paePending={c.tce?.status === 'approved' && !['approved', 'signed'].includes(c.pae?.status ?? '')}
          taxIdType={c.tce?.company_tax_id_type}
        />
      )}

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
                <dd>
                  <strong>{TCE_STATUS_LABEL[c.tce.status as TceStatus]}</strong>
                </dd>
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
            Supervisor, departamento e cronograma de atividades. A contagem oficial do estágio começa com o TCE e o PAE
            assinados (RN-PAE-01).
          </p>
        </section>
      )}

      {c.modality === 'equivalence' && (
        <section className="card">
          <h2>Pedido de equivalência</h2>
          {c.equivalence && (
            <p>
              Situação: <strong>{EQUIVALENCE_STATUS_LABEL[c.equivalence.status]}</strong>
              {c.equivalence.decision && <> · {DECISION_LABEL[c.equivalence.decision]}</>}
              {c.equivalence.decision === 'partial_equivalence' && <> ({c.equivalence.remaining_hours} horas a cumprir)</>}
            </p>
          )}
          <p>
            <Link className="button-link" to={`/aluno/processos/${c.id}/equivalencia`}>
              {c.equivalence ? 'Ver / editar o pedido' : 'Preencher o pedido'}
            </Link>
          </p>
          <p className="muted small">
            Tipo de vínculo, declaração para a empresa (ou o contador) assinar e os documentos comprobatórios. A decisão é do
            coordenador de estágio; a ficha é assinada no papel pelo coordenador de curso.
          </p>
        </section>
      )}

      {c.modality === 'conventional' && <TceChangesSection kase={c} />}
      {c.modality === 'conventional' && <PartialReportsSection kase={c} />}
      {c.modality === 'conventional' && c.valid_start_date && <EvaluationPanel kase={c} role="student" />}

      {c.modality === 'equivalence' ? (
        <CaseDocuments
          caseId={c.id}
          canUpload={caseAcceptsDocuments(c.status)}
          kinds={[...EQ_UPLOAD_KINDS, 'other']}
          lockedKinds={['draft', 'changes_requested'].includes(c.equivalence?.status ?? 'draft') ? [] : EQ_UPLOAD_KINDS}
          description="Anexe as cópias dos documentos do seu vínculo (também pela página do pedido). Depois do envio, só o coordenador libera a troca."
        />
      ) : (
        <CaseDocuments
          caseId={c.id}
          canUpload={caseAcceptsDocuments(c.status)}
          lockedKinds={['draft', 'changes_requested'].includes(c.tce?.status ?? 'draft') ? [] : ['insurance_copy']}
        />
      )}

      <p>
        <Link to="/aluno">Voltar</Link>
      </p>
    </>
  )
}
