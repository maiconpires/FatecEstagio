import { describe, expect, it } from 'vitest'
import { utils, write } from 'xlsx'
import { normalizeDate, normalizeHeader, parseRosterFile, parseRosterMatrix } from './parseRoster.ts'

const HEADER = ['RA', 'Nome Completo', 'CPF', 'RG', 'Email Institucional', 'Email1', 'Email2', 'Telefone1', 'Telefone2', 'Curso', 'Semestre/Período']

/** Cabeçalho exato do CSV gerado por tools/siga-exporter. */
const SIGA_HEADER =
  'RA;Nome;Nome Social;CPF;Nascimento;Nacionalidade;Naturalidade;Sexo;RG/RNE;Email Institucional;Email1;Email2;Telefone1;Telefone2;Curso'

describe('normalizeHeader', () => {
  it('ignora acento, caixa e pontuação', () => {
    expect(normalizeHeader(' Semestre/Período ')).toBe('semestreperiodo')
    expect(normalizeHeader('E-mail 1')).toBe('email1')
    expect(normalizeHeader('RG/RNE')).toBe('rgrne')
  })
})

describe('normalizeDate', () => {
  it('aceita DD/MM/AAAA e AAAA-MM-DD', () => {
    expect(normalizeDate('04/03/2001')).toBe('2001-03-04')
    expect(normalizeDate('4/3/2001')).toBe('2001-03-04')
    expect(normalizeDate('2001-03-04')).toBe('2001-03-04')
  })
  it('recusa datas inexistentes ou em outro formato', () => {
    expect(normalizeDate('31/02/2001')).toBeNull()
    expect(normalizeDate('2001/03/04')).toBeNull()
    expect(normalizeDate('//')).toBeNull()
  })
})

describe('parseRosterMatrix', () => {
  it('mapeia colunas pelo cabeçalho e normaliza e-mails', () => {
    const r = parseRosterMatrix([
      HEADER,
      ['123', 'Fulano de Tal', '123.456.789-09', '12.345.678-9', 'Fulano@Aluno.CPS.sp.gov.br', 'Fulano@Gmail.com', '', '19 99999-0000', '', 'DSM', '3'],
    ])
    expect(r.missingColumns).toEqual([])
    expect(r.rowErrors).toEqual([])
    expect(r.rows).toEqual([
      {
        ra: '123',
        full_name: 'Fulano de Tal',
        social_name: '',
        cpf: '123.456.789-09',
        rg: '12.345.678-9',
        birth_date: '',
        nationality: '',
        birthplace: '',
        sex: '',
        email_institutional: 'fulano@aluno.cps.sp.gov.br',
        email1: 'fulano@gmail.com',
        email2: '',
        phone1: '19 99999-0000',
        phone2: '',
        course: 'DSM',
        semester: '3',
        line: 2,
      },
    ])
  })

  it('aceita colunas em outra ordem e sem as opcionais', () => {
    const r = parseRosterMatrix([
      ['E-mail', 'Matrícula', 'Nome', 'Email CPS'],
      ['a@b.com', '9', 'Ciclana', 'c@aluno.cps.sp.gov.br'],
    ])
    expect(r.rows[0]).toMatchObject({ ra: '9', full_name: 'Ciclana', email1: 'a@b.com', email_institutional: 'c@aluno.cps.sp.gov.br', cpf: '' })
  })

  it('aceita só o e-mail institucional como coluna de e-mail', () => {
    const r = parseRosterMatrix([
      ['RA', 'Nome', 'Email Institucional'],
      ['9', 'Ciclana', 'Ciclana@Aluno.CPS.sp.gov.br'],
    ])
    expect(r.rows[0]).toMatchObject({ email_institutional: 'ciclana@aluno.cps.sp.gov.br', email1: '' })
  })

  it('aponta colunas obrigatórias ausentes e não importa nada', () => {
    const r = parseRosterMatrix([['RA', 'CPF'], ['1', '12345678909']])
    expect(r.missingColumns).toEqual(['Nome completo', 'Email Institucional'])
    expect(r.rows).toEqual([])
  })

  it('separa linhas com erro, com o número da linha da planilha', () => {
    const r = parseRosterMatrix([
      HEADER,
      ['1', 'Ok', '', '', 'ok@aluno.cps.sp.gov.br', '', '', '', '', '', ''],
      ['', '', '', '', '', '', '', '', '', '', ''], // em branco: ignorada
      ['', 'Sem RA', '123', '', 'i@aluno.cps.sp.gov.br', 'invalido', 'x@', '', '', '', ''],
      ['2', 'Só pessoal', '', '', '', 'p@x.com', '', '', '', '', ''],
    ])
    expect(r.rows.map((x) => x.ra)).toEqual(['1'])
    expect(r.rowErrors).toEqual([
      { row: 4, ra: '', errors: ['RA vazio', 'Email1 inválido', 'Email2 inválido', 'CPF deve ter 11 dígitos'] },
      { row: 5, ra: '2', errors: ['Sem e-mail institucional'] },
    ])
  })

  it('recusa nascimento inválido', () => {
    const r = parseRosterMatrix([
      ['RA', 'Nome', 'Email Institucional', 'Nascimento'],
      ['1', 'X', 'x@aluno.cps.sp.gov.br', '31/02/2001'],
    ])
    expect(r.rowErrors[0].errors).toEqual(['Nascimento inválido (use DD/MM/AAAA)'])
  })
})

describe('parseRosterFile', () => {
  it('lê .xlsx', () => {
    const ws = utils.aoa_to_sheet([HEADER, ['7', 'Beltrano', '', '', 'b@aluno.cps.sp.gov.br', 'b@x.com', '', '', '', 'GE', '1']])
    const wb = utils.book_new()
    utils.book_append_sheet(wb, ws, 'Alunos')
    const buf = write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
    expect(parseRosterFile('alunos.xlsx', buf).rows[0]).toMatchObject({ ra: '7', course: 'GE' })
  })

  it('lê .csv em Windows-1252 com ponto e vírgula (Excel PT-BR)', () => {
    const csv = 'RA;Nome;Email Institucional;Curso\r\n5;João Conceição;j@aluno.cps.sp.gov.br;Gestão\r\n'
    const bytes = Uint8Array.from([...csv].map((c) => c.charCodeAt(0))) // latin-1
    const r = parseRosterFile('alunos.csv', bytes.buffer)
    expect(r.rows[0]).toMatchObject({ ra: '5', full_name: 'João Conceição', course: 'Gestão' })
  })

  it('lê o CSV do exportador do SIGA (UTF-8 com BOM) sem perder zeros à esquerda', () => {
    const csv =
      '﻿' +
      SIGA_HEADER +
      '\r\n' +
      '1200482123099;Maria Exemplo;Mari;01234567890;04/03/2001;Brasileira;Mococa/SP;Feminino;012345678;' +
      'maria.exemplo@aluno.cps.sp.gov.br;maria@exemplo.com;;(19) 99999-0000;(19) 3656-0000;GESTAO RH\r\n'
    const r = parseRosterFile('siga-alunos-em-curso.csv', new TextEncoder().encode(csv).buffer as ArrayBuffer)
    expect(r.missingColumns).toEqual([])
    expect(r.rowErrors).toEqual([])
    expect(r.rows[0]).toEqual({
      ra: '1200482123099',
      full_name: 'Maria Exemplo',
      social_name: 'Mari',
      cpf: '01234567890',
      rg: '012345678',
      birth_date: '2001-03-04',
      nationality: 'Brasileira',
      birthplace: 'Mococa/SP',
      sex: 'Feminino',
      email_institutional: 'maria.exemplo@aluno.cps.sp.gov.br',
      email1: 'maria@exemplo.com',
      email2: '',
      phone1: '(19) 99999-0000',
      phone2: '(19) 3656-0000',
      course: 'GESTAO RH',
      semester: '',
      line: 2,
    })
  })
})
