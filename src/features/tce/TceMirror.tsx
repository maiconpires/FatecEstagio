import { DocxMirror } from '../../lib/docgen/DocxMirror.tsx'
import { buildTceBlob, fetchTceDocumentData } from './tceData.ts'

/** Espelho do TCE. `version` (updated_at do TCE) recarrega o espelho quando o TCE muda. */
export function TceMirror({ caseId, version }: { caseId: string; version: string }) {
  return (
    <DocxMirror
      queryKey={['tce-mirror', caseId, version]}
      fetchData={() => fetchTceDocumentData(caseId)}
      buildBlob={async (d) => (await buildTceBlob(d)).blob}
      label="Espelho do TCE"
    />
  )
}
