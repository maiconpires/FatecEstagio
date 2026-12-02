import { describe, expect, it } from 'vitest'
import {
  displayName,
  filterStudents,
  normalizeSearch,
  outlookComposeUrl,
  whatsappNumber,
  whatsappUrl,
  type CourseStudent,
} from './coordinatorData.ts'

describe('contato com o aluno', () => {
  it('monta o link do Outlook na web com o destinatário', () => {
    expect(outlookComposeUrl('ana@fatec.sp.gov.br')).toBe(
      'https://outlook.office.com/mail/deeplink/compose?to=ana%40fatec.sp.gov.br',
    )
  })

  it('normaliza celular para o WhatsApp (55 + DDD + número)', () => {
    expect(whatsappNumber('(19) 99876-5432')).toBe('5519998765432')
    expect(whatsappNumber('19998765432')).toBe('5519998765432')
    expect(whatsappNumber('+55 19 99876-5432')).toBe('5519998765432')
    expect(whatsappUrl('(19) 99876-5432')).toBe('https://web.whatsapp.com/send?phone=5519998765432')
  })

  it('telefone fixo ou fora do padrão não vira link do WhatsApp', () => {
    expect(whatsappNumber('(19) 3665-1234')).toBeNull()
    expect(whatsappNumber('99876-5432')).toBeNull()
    expect(whatsappUrl('abc')).toBeNull()
  })
})

const base: CourseStudent = {
  ra: '',
  full_name: '',
  social_name: null,
  email_institutional: null,
  email1: null,
  email2: null,
  phone1: null,
  phone2: null,
  semester: null,
  linked: false,
}

const alunos: CourseStudent[] = [
  { ...base, ra: '1200482123001', full_name: 'João Conceição da Silva', email_institutional: 'joao.silva@aluno.cps.sp.gov.br' },
  { ...base, ra: '1200482123002', full_name: 'Maria Souza', social_name: 'Mari Souza' },
  { ...base, ra: '1200482123003', full_name: 'Ana Paula Lima', email1: 'aninha@example.com' },
]

describe('normalizeSearch', () => {
  it('ignora acento e caixa', () => {
    expect(normalizeSearch('  JOÃO Conceição ')).toBe('joao conceicao')
  })
})

describe('displayName', () => {
  it('usa o nome social quando existe', () => {
    expect(displayName(alunos[1])).toBe('Mari Souza')
    expect(displayName(alunos[0])).toBe('João Conceição da Silva')
  })
})

describe('filterStudents', () => {
  const ras = (q: string) => filterStudents(alunos, q).map((s) => s.ra.slice(-3))

  it('busca vazia devolve todos', () => {
    expect(ras('  ')).toEqual(['001', '002', '003'])
  })

  it('casa sem acento, por partes do nome, em qualquer ordem', () => {
    expect(ras('joao silva')).toEqual(['001'])
    expect(ras('silva joao')).toEqual(['001'])
  })

  it('busca também no nome social, RA e e-mails', () => {
    expect(ras('mari')).toEqual(['002'])
    expect(ras('123003')).toEqual(['003'])
    expect(ras('aninha')).toEqual(['003'])
    expect(ras('joao.silva@')).toEqual(['001'])
  })

  it('exige todas as palavras', () => {
    expect(ras('ana souza')).toEqual([])
  })
})
