import { useMemo } from 'react'
import {
  displayName,
  outlookComposeUrl,
  useCourseStudents,
  whatsappUrl,
  type CourseStudent,
} from './coordinatorData.ts'
import { useCourseProcess } from './processesData.ts'

/** Sem vazios e sem repetição (o SIGA às vezes tem o mesmo telefone duas vezes). */
function unique(values: (string | null)[]) {
  return [...new Set(values.filter((v): v is string => !!v))]
}

/**
 * Contato do aluno para o coordenador: e-mail abre o Outlook na web (Office 365) com o destinatário
 * preenchido; celular abre a conversa no WhatsApp Web (fixo fica como texto).
 */
export function ContactLinks({ student }: { student: CourseStudent }) {
  const emails = unique([student.email_institutional, student.email1, student.email2])
  const phones = unique([student.phone1, student.phone2])

  return (
    <>
      {emails.map((e) => (
        <a
          key={e}
          className="small"
          href={outlookComposeUrl(e)}
          target="_blank"
          rel="noopener noreferrer"
          title="Escrever no Outlook (Office 365)"
        >
          {e}
        </a>
      ))}
      {phones.length > 0 && (
        <span className="small">
          {phones.map((p, i) => {
            const url = whatsappUrl(p)
            return (
              <span key={p}>
                {i > 0 && ' · '}
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" title="Conversar no WhatsApp Web">
                    {p}
                  </a>
                ) : (
                  p
                )}
              </span>
            )
          })}
        </span>
      )}
    </>
  )
}

/** Contato do aluno do processo, para o cabeçalho das telas de análise (busca pelo RA do processo). */
export function CaseStudentContact({ caseId, showName = false }: { caseId: string | undefined; showName?: boolean }) {
  const process = useCourseProcess(caseId)
  const students = useCourseStudents(true)
  const ra = process.data?.student?.ra ?? null
  const student = useMemo(() => students.data?.find((s) => s.ra === ra) ?? null, [students.data, ra])
  if (!student) return null
  return (
    <p className="small contact-links">
      {showName ? <strong>{displayName(student)}</strong> : <span className="muted">Contato:</span>} <ContactLinks student={student} />
    </p>
  )
}
