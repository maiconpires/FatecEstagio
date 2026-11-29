import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CancelReason } from './equivalenceDocument.ts'
import { CANCEL_REASON_LABEL, cancelEquivalence } from './equivalenceData.ts'

/**
 * Encerrar o processo de equivalência sem parecer (falecimento, desistência do estágio ou do curso), em qualquer
 * etapa antes da ficha assinada — inclusive na pré-análise ou sem pedido criado. Não pode ser desfeito.
 */
export function CancelEquivalence({ caseId }: { caseId: string }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState<CancelReason | ''>('')
  const [note, setNote] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const cancel = useMutation({
    mutationFn: () => cancelEquivalence(caseId, reason as CancelReason, note),
    onSuccess: () => {
      for (const key of [['equivalence', caseId], ['case', caseId], ['coordinator-queue'], ['coordinator-processes']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
  const valid = reason !== '' && (reason !== 'other' || note.trim() !== '') && confirmed

  return (
    <details className="card">
      <summary>Encerrar o processo sem parecer</summary>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          cancel.mutate()
        }}
      >
        <p className="small muted">
          Para falecimento do aluno ou desistência do estágio ou do curso. O processo é encerrado sem parecer de
          equivalência e não pode ser reaberto.
        </p>
        <fieldset>
          <legend>Motivo</legend>
          {(Object.keys(CANCEL_REASON_LABEL) as CancelReason[]).map((r) => (
            <label key={r} className="choice">
              <input type="radio" name="cancel-reason" checked={reason === r} onChange={() => setReason(r)} />
              {CANCEL_REASON_LABEL[r]}
            </label>
          ))}
        </fieldset>
        <label>
          Observação {reason === 'other' ? '(obrigatória)' : '(opcional)'}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="choice small">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          Confirmo o encerramento sem parecer
        </label>
        <button type="submit" className="secondary" disabled={!valid || cancel.isPending}>
          {cancel.isPending ? 'Encerrando…' : 'Encerrar o processo'}
        </button>
        {cancel.error && (
          <p role="alert" className="error">
            {cancel.error.message}
          </p>
        )}
      </form>
    </details>
  )
}
