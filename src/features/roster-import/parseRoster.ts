import { read, utils } from 'xlsx'

/** Linha no formato esperado pela rpc import_student_roster. */
export type RosterRow = {
  ra: string
  full_name: string
  social_name: string
  cpf: string
  rg: string
  /** AAAA-MM-DD (convertido de DD/MM/AAAA), ou vazio. */
  birth_date: string
  nationality: string
  birthplace: string
  sex: string
  email_institutional: string
  email1: string
  email2: string
  phone1: string
  phone2: string
  course: string
  semester: string
}

type Field = keyof RosterRow

/** Linha + nº da linha na planilha, para o relatório de erros do servidor casar com o arquivo. */
export type RosterRowWithLine = RosterRow & { line: number }

export type RowError = { row: number; ra: string; errors: string[] }

export type ParsedRoster = {
  rows: RosterRowWithLine[]
  /** Colunas obrigatórias ausentes no cabeçalho — se houver, nada é importado. */
  missingColumns: string[]
  /** Erros de formato detectados no navegador (linha = número na planilha). */
  rowErrors: RowError[]
}

/** Nomes aceitos no cabeçalho (comparados sem acento, caixa, espaço ou pontuação). */
const HEADER_ALIASES: Record<Field, string[]> = {
  ra: ['ra', 'matricula', 'registroacademico'],
  full_name: ['nome', 'nomecompleto', 'aluno', 'nomedoaluno'],
  social_name: ['nomesocial'],
  cpf: ['cpf'],
  rg: ['rg', 'rgrne', 'rne'],
  birth_date: ['nascimento', 'datanascimento', 'datadenascimento', 'dtnascimento'],
  nationality: ['nacionalidade'],
  birthplace: ['naturalidade', 'naturalde'],
  sex: ['sexo'],
  email_institutional: ['emailinstitucional', 'emailinstitucionalcps', 'emailcps'],
  email1: ['email1', 'email', 'email01', 'emailpessoal', 'emailpessoal1'],
  email2: ['email2', 'email02', 'emailpessoal2'],
  phone1: ['telefone1', 'telefone', 'fone1', 'celular', 'telefone01'],
  phone2: ['telefone2', 'fone2', 'telefone02'],
  course: ['curso'],
  semester: ['semestre', 'periodo', 'semestreperiodo'],
}

const FIELDS = Object.keys(HEADER_ALIASES) as Field[]
const EMAIL_FIELDS = ['email_institutional', 'email1', 'email2'] as const

const LABEL: Record<Field, string> = {
  ra: 'RA',
  full_name: 'Nome completo',
  social_name: 'Nome social',
  cpf: 'CPF',
  rg: 'RG/RNE',
  birth_date: 'Nascimento',
  nationality: 'Nacionalidade',
  birthplace: 'Naturalidade',
  sex: 'Sexo',
  email_institutional: 'Email Institucional',
  email1: 'Email1',
  email2: 'Email2',
  phone1: 'Telefone1',
  phone2: 'Telefone2',
  course: 'Curso',
  semester: 'Semestre/Período',
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function normalizeHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function fieldForHeader(header: string): Field | undefined {
  const n = normalizeHeader(header)
  return FIELDS.find((f) => HEADER_ALIASES[f].includes(n))
}

/** DD/MM/AAAA (SIGA, Excel PT-BR) ou AAAA-MM-DD → AAAA-MM-DD; null se inválida. */
export function normalizeDate(s: string): string | null {
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!br && !iso) return null
  const [y, mo, d] = br ? [+br[3], +br[2], +br[1]] : [+iso![1], +iso![2], +iso![3]]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** CSV exportado pelo Excel em PT-BR costuma vir em Windows-1252, não UTF-8. */
function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

export function parseRosterFile(fileName: string, buf: ArrayBuffer): ParsedRoster {
  const isCsv = /\.(csv|txt)$/i.test(fileName)
  // CSV com raw:true: tudo como texto — sem isso CPF/RA perdem zeros à esquerda
  // e datas viram número de série.
  const wb = isCsv ? read(decodeText(buf), { type: 'string', raw: true }) : read(buf, { type: 'array' })
  const sheet = wb.Sheets[wb.SheetNames[0]]
  if (!sheet) return { rows: [], missingColumns: [LABEL.ra, LABEL.full_name, 'Email'], rowErrors: [] }

  // raw:false → valores como o Excel exibe (preserva zeros à esquerda formatados).
  const matrix = utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '', raw: false, blankrows: false })
  return parseRosterMatrix(matrix)
}

/** Separado de parseRosterFile para ser testável sem arquivo. */
export function parseRosterMatrix(matrix: unknown[][]): ParsedRoster {
  const [header = [], ...body] = matrix
  const colOf = new Map<Field, number>()
  header.forEach((h, i) => {
    const f = fieldForHeader(String(h ?? ''))
    if (f && !colOf.has(f)) colOf.set(f, i)
  })

  const missingColumns: string[] = (['ra', 'full_name'] as Field[]).filter((f) => !colOf.has(f)).map((f) => LABEL[f])
  if (!EMAIL_FIELDS.some((f) => colOf.has(f))) missingColumns.push('Email (Institucional, Email1 ou Email2)')
  if (missingColumns.length > 0) return { rows: [], missingColumns, rowErrors: [] }

  const rows: RosterRowWithLine[] = []
  const rowErrors: RowError[] = []

  body.forEach((cells, i) => {
    const get = (f: Field) => {
      const idx = colOf.get(f)
      return idx === undefined ? '' : String(cells[idx] ?? '').trim()
    }
    const row = Object.fromEntries(FIELDS.map((f) => [f, get(f)])) as RosterRow
    for (const f of EMAIL_FIELDS) row[f] = row[f].toLowerCase()

    if (Object.values(row).every((v) => v === '')) return // linha em branco

    const errors: string[] = []
    if (!row.ra) errors.push('RA vazio')
    if (!row.full_name) errors.push('Nome vazio')
    if (EMAIL_FIELDS.every((f) => !row[f])) errors.push('Sem e-mail (Institucional, Email1 ou Email2)')
    for (const f of EMAIL_FIELDS) {
      if (row[f] && !EMAIL_RE.test(row[f])) errors.push(`${LABEL[f]} inválido`)
    }
    if (row.cpf && row.cpf.replace(/\D/g, '').length !== 11) errors.push('CPF deve ter 11 dígitos')
    if (row.birth_date) {
      const iso = normalizeDate(row.birth_date)
      if (iso) row.birth_date = iso
      else errors.push('Nascimento inválido (use DD/MM/AAAA)')
    }

    const line = i + 2 // +2: cabeçalho e base 1
    if (errors.length > 0) {
      rowErrors.push({ row: line, ra: row.ra, errors })
    } else {
      rows.push({ ...row, line })
    }
  })

  return { rows, missingColumns, rowErrors }
}
