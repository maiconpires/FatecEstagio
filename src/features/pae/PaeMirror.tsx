import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { buildPaeBlob, fetchPaeDocumentData } from './paeData.ts'

/** Espelho do PAE. `version` (updated_at do PAE) recarrega o espelho quando o PAE muda. */
export function PaeMirror({ caseId, version }: { caseId: string; version: string }) {
  return (
    <DocxMirror
      queryKey={['pae-mirror', caseId, version]}
      fetchData={() => fetchPaeDocumentData(caseId)}
      buildBlob={async (d) => (await buildPaeBlob(d)).blob}
      label="Espelho do PAE"
    />
  )
}
