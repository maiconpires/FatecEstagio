import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { ANNEX_LABEL, annexFor } from './annex.ts'
import { createCase, newCaseSchema, toCaseRow, useMyCases, type NewCaseForm } from './casesData.ts'

const ONGOING = new Set(['open', 'active', 'extended'])

/** T011 / RF-01 / RF-02: abrir processo e ver qual Anexo de TCE será usado. */
export function NewCasePage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const myCases = useMyCases()
  const ongoing = (myCases.data ?? []).filter((c) => ONGOING.has(c.status))

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<NewCaseForm>({
    resolver: zodResolver(newCaseSchema),
    defaultValues: { pcd: false, pcdJustification: '' },
  })

  const values = useWatch({ control })
  const conventional = values.modality === 'conventional'
  const row = values.modality
    ? toCaseRow({ ...values, modality: values.modality, pcd: !!values.pcd, pcdJustification: values.pcdJustification ?? '' })
    : null
  // Só com as respostas completas: obrigatório exige também a de remuneração.
  const answered = values.mandatory === 'no' || (values.mandatory === 'yes' && !!values.paid)
  const annex = row && conventional && answered ? annexFor(row.is_mandatory, row.is_paid) : null

  const create = useMutation({
    mutationFn: createCase,
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ['my-cases'] })
      navigate(`/aluno/processos/${id}`)
    },
  })

  return (
    <form className="form" onSubmit={handleSubmit((f) => create.mutate(f))}>
      <h1>Abrir novo processo</h1>

      {ongoing.length > 0 && (
        <p className="notice">
          Você já tem {ongoing.length === 1 ? 'um processo em aberto' : `${ongoing.length} processos em aberto`}.
          Abra outro só se for mesmo um estágio diferente.
        </p>
      )}

      <fieldset>
        <legend>Modalidade</legend>
        <label className="choice">
          <input type="radio" value="conventional" {...register('modality')} />
          <span>
            <strong>Estágio convencional</strong>
            <span className="muted small">Estágio em empresa ou instituição, com Termo de Compromisso (TCE).</span>
          </span>
        </label>
        <label className="choice">
          <input type="radio" value="equivalence" {...register('modality')} />
          <span>
            <strong>Estágio por equivalência</strong>
            <span className="muted small">
              Aproveitamento de experiência profissional (CLT, sócio/dono, MEI, autônomo, RPA).
            </span>
          </span>
        </label>
        {errors.modality && <p className="error">{errors.modality.message}</p>}
      </fieldset>

      {conventional && (
        <fieldset>
          <legend>Sobre o estágio</legend>
          <div>
            <p className="label">O estágio é obrigatório no seu curso?</p>
            <label className="choice inline">
              <input type="radio" value="yes" {...register('mandatory')} /> Sim, obrigatório
            </label>
            <label className="choice inline">
              <input type="radio" value="no" {...register('mandatory')} /> Não obrigatório
            </label>
            {errors.mandatory && <p className="error">{errors.mandatory.message}</p>}
          </div>

          {values.mandatory === 'yes' && (
            <div>
              <p className="label">O estágio é remunerado (tem bolsa-estágio)?</p>
              <label className="choice inline">
                <input type="radio" value="yes" {...register('paid')} /> Sim, remunerado
              </label>
              <label className="choice inline">
                <input type="radio" value="no" {...register('paid')} /> Não remunerado
              </label>
              {errors.paid && <p className="error">{errors.paid.message}</p>}
            </div>
          )}
          {values.mandatory === 'no' && (
            <p className="muted small">Estágio não obrigatório é sempre remunerado (bolsa-estágio).</p>
          )}

          <label className="choice">
            <input type="checkbox" {...register('pcd')} />
            <span>
              Sou estagiário(a) com deficiência
              <span className="muted small">
                Libera estágio de mais de 2 anos na mesma concedente (Lei 11.788, art. 11).
              </span>
            </span>
          </label>
          {values.pcd && (
            <label>
              Justificativa
              <textarea rows={3} {...register('pcdJustification')} />
              {errors.pcdJustification && <span className="error">{errors.pcdJustification.message}</span>}
            </label>
          )}
        </fieldset>
      )}

      {annex && (
        <section className="card" aria-live="polite">
          <h2>Termo de Compromisso que será usado</h2>
          <p>
            <strong>{ANNEX_LABEL[annex]}</strong>
          </p>
          {annex === 'C' ? (
            <p className="muted small">
              A variante (concedente com CNPJ, CPF ou CREA) é definida quando você cadastrar a concedente.
            </p>
          ) : (
            <p className="muted small">
              Este modelo é para concedente com CNPJ. Se a concedente for pessoa física ou registrada no CREA,
              procure a coordenação de estágio antes de continuar.
            </p>
          )}
        </section>
      )}

      {create.error && (
        <p role="alert" className="error">
          Não foi possível abrir o processo. {create.error.message}
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Abrindo…' : 'Abrir processo'}
        </button>
        <Link to="/aluno">Cancelar</Link>
      </div>
    </form>
  )
}
