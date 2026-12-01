import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router'
import type { TaxIdType } from '../cases/annex.ts'
import tce1 from './img/tce-1.jpg'
import tce2 from './img/tce-2.jpg'
import tce3 from './img/tce-3.jpg'
import pae1 from './img/pae-1.jpg'
import pae2 from './img/pae-2.jpg'
import { Counter, Crop, Printer, Scene, Sig, Stack, Stamp, StatusRow, Step, Thumbs as PageThumbs, Trail, Zone, type CropBox } from './guideParts.tsx'
import { d, useMotion, type Box } from './guideUtils.ts'
import './guides.css'

type Props = {
  /** Mostra os passos do TCE / do PAE (na página pública, os dois). */
  tce: boolean
  pae: boolean
  /** Na página do processo: links para o TCE e o PAE do aluno. */
  caseId?: string
  /** Concedente sem CNPJ: aviso sobre o carimbo. */
  taxIdType?: TaxIdType
  /** TCE aprovado e PAE ainda a caminho da aprovação. */
  paePending?: boolean
  /** Título do quadro (h2); a página pública usa o próprio h1. */
  heading?: boolean
}

/**
 * Passo a passo ilustrado da parte no papel depois da aprovação do TCE e/ou do PAE
 * (RN-TCE-06 revista; spec §8 "Entrega do TCE e do PAE em papel", 2026-11-30). As páginas
 * são dos templates reais com dados fictícios (npm run build:guide-images); assinaturas,
 * carimbos e rubricas são desenhados por cima, em % da página.
 */
export function DeliveryGuide({ tce, pae, caseId, taxIdType, paePending, heading = true }: Props) {
  const motion = useMotion()
  const both = tce && pae
  const what = both ? 'O TCE e o PAE foram aprovados' : tce ? 'O TCE foi aprovado' : 'O PAE foi aprovado'
  const docs = both ? 'os dois documentos' : tce ? 'o TCE' : 'o PAE'
  const ofDocs = both ? 'do TCE e do PAE' : tce ? 'do TCE' : 'do PAE'
  const tceLink = caseId ? <Link to={`/aluno/processos/${caseId}/tce`}>página do TCE</Link> : 'página do TCE'
  const paeLink = caseId ? <Link to={`/aluno/processos/${caseId}/pae`}>página do PAE</Link> : 'página do PAE'
  const steps: [string, string][] = [
    ['g1', 'Imprimir'],
    ['g2', 'Assinar e rubricar'],
    ['g3', 'Empresa'],
    ['g4', 'Entregar'],
    ['g5', 'Retirar as vias'],
    ['g6', 'Conferir no sistema'],
  ]

  return (
    <section className={`card guide-ill${motion ? ' motion' : ''}`}>
      {heading && <h2>O que fazer agora: imprimir, assinar e entregar</h2>}
      <p>
        {caseId ? `${what} pelo coordenador de estágio. ` : 'Depois que o coordenador de estágio aprova o TCE e o PAE, '}
        {caseId ? 'Falta' : 'falta'} a parte no papel. Siga os passos abaixo, na ordem. Leva alguns dias, então comece logo.
      </p>
      {tce && (
        <p className="notice">
          <strong>Importante:</strong> você só pode começar o estágio na empresa depois que o TCE estiver assinado por
          todos: você, a empresa e a Fatec.
        </p>
      )}
      {paePending && (
        <p className="notice">
          Seu PAE ainda não foi aprovado. O ideal é entregar o TCE e o PAE juntos. Se o estágio precisa começar logo,
          entregue o TCE (com a cópia da apólice) agora e o PAE depois que ele for aprovado. Mas atenção: as horas do
          estágio só começam a contar quando os dois estiverem assinados.
        </p>
      )}
      {!tce && pae && <p className="muted">O TCE já foi entregue. Agora falta só o PAE.</p>}

      <Trail steps={steps} />

      {/* ---------------------------------------------------------------- 1 */}
      <Step id="g1" n={1} title="Baixe e imprima">
        <ul>
          {tce && (
            <li>
              <strong>TCE</strong>: baixe na {tceLink} e imprima <strong>3 vias</strong> (3 cópias completas, com todas as
              páginas). Baixe no dia em que for imprimir: a data no fim do TCE é a data do download.
            </li>
          )}
          {pae && (
            <li>
              <strong>PAE</strong>: baixe na {paeLink}. Ele precisa ser impresso no <strong>papel timbrado da empresa</strong>{' '}
              (o papel com o nome e o logotipo dela): mande o arquivo para a empresa imprimir ou peça folhas timbradas.
              Também são <strong>3 vias</strong>.
            </li>
          )}
          {tce && (
            <li>
              <strong>Cópia da apólice de seguro</strong>: imprima 1 cópia (a mesma que você anexou no sistema).
            </li>
          )}
        </ul>
        <Scene>
          <div className="print-row">
            <Printer />
            <div className="what">
              {tce && (
                <div>
                  <Stack src={tce1} alt="Primeira página do TCE (exemplo)" />
                  <b>TCE</b>
                  <span className="count">3 vias</span>
                  <span className="small">todas as páginas</span>
                </div>
              )}
              {pae && (
                <div>
                  <Stack src={pae1} alt="Primeira página do PAE (exemplo)">
                    <span className="letterhead a-fade" style={d(2.6)}>
                      <i />
                      EMPRESA
                      <br />
                      EXEMPLO
                    </span>
                  </Stack>
                  <b>PAE</b>
                  <span className="count">3 vias</span>
                  <span className="small">no papel timbrado da empresa</span>
                </div>
              )}
              {tce && (
                <div>
                  <PolicySheet />
                  <b>Apólice de seguro</b>
                  <span className="count">1 cópia</span>
                  <span className="small">a mesma anexada no sistema</span>
                </div>
              )}
            </div>
          </div>
          <div className="right-wrong">
            <div className="rw ok">
              <span className="ico">✓</span>
              <span>
                Achou um erro? <strong>Não imprima</strong>: fale com o coordenador de estágio. Ele devolve o documento
                para você corrigir no sistema.
              </span>
            </div>
            <div className="rw no">
              <span className="ico">✕</span>
              <span>
                Não mude nada no arquivo e <strong>não corrija nada à caneta</strong>.
              </span>
            </div>
          </div>
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 2 */}
      <Step id="g2" n={2} title="Assine e rubrique você" note="(com caneta, nas 3 vias)">
        <ul>
          {tce && <li>No TCE: assine em cima do seu nome, onde está escrito “ESTAGIÁRIO”.</li>}
          {pae && <li>No PAE: assine no quadro “Estagiário — Identificação e assinatura”.</li>}
          <li>
            <strong>Rubrique</strong> (faça a sua rubrica, uma assinatura abreviada) em todas as outras páginas {ofDocs},
            menos na página das assinaturas.
          </li>
        </ul>
        <Scene caption="Onde você assina. As imagens são do modelo real, com dados fictícios.">
          <div className="crops">
            {tce && (
              <Crop title="TCE — última página" src={tce3} box={TCE_CROP} alt="Última página do TCE (exemplo)">
                <Zone kind="hl" box={STUDENT_TCE} tag="Você assina aqui" />
                <Sig box={SIG_STUDENT_TCE} color="blue" delay={0.5} />
              </Crop>
            )}
            {pae && (
              <Crop title="PAE — última página" src={pae2} box={PAE_CROP} alt="Última página do PAE (exemplo)">
                <Zone kind="hl" box={STUDENT_PAE} tag="Você assina aqui" />
                <Sig box={SIG_STUDENT_PAE} color="blue" delay={0.5} />
              </Crop>
            )}
          </div>
        </Scene>
        <Scene caption="Sua rubrica vai no canto de baixo de cada página.">
          <p className="doc-title">Rubrica: em todas as páginas, menos a das assinaturas</p>
          <Thumbs tce={tce} pae={pae} who="student" />
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 3 */}
      <Step id="g3" n={3} title="Leve à empresa para assinar e carimbar" note="(as 3 vias)">
        <ul>
          {tce && (
            <li>
              No TCE: o <strong>representante legal</strong> (a pessoa informada no TCE) assina em cima do nome dele, onde
              está “CONCEDENTE DE ESTÁGIO”, e coloca o carimbo da empresa.
            </li>
          )}
          {pae && (
            <li>
              No PAE: no quadro “Empresa”, o <strong>supervisor</strong> do estágio assina e coloca o carimbo da empresa
              (com CNPJ) e o carimbo dele.
            </li>
          )}
          <li>
            O <strong>supervisor</strong> do estágio também rubrica todas as outras páginas {ofDocs}, menos a página das
            assinaturas, como você fez.
          </li>
          {taxIdType && taxIdType !== 'cnpj' && (
            <li>
              Se a concedente não tem carimbo com CNPJ (pessoa física ou profissional com CREA), pergunte ao coordenador de
              estágio como fazer antes de entregar.
            </li>
          )}
          <li>
            Os espaços da Fatec ficam em branco: {tce && '“Coordenador de Unidade” no TCE'}
            {both && ' e '}
            {pae && '“Coordenador de estágios — Parecer” no PAE'}. Não assine nem escreva neles.
          </li>
          {pae && (
            <li>
              O “Período real de execução” do PAE sai em branco de propósito, para ser preenchido à mão. Se tiver dúvida
              sobre ele, pergunte ao coordenador de estágio.
            </li>
          )}
          <li>Antes de sair da empresa, confira as 3 vias: nenhuma pode ficar sem assinatura, rubrica ou carimbo.</li>
        </ul>
        <Scene caption="Assinatura e carimbo da empresa. As áreas listradas são da Fatec: ficam em branco.">
          <div className="crops">
            {tce && (
              <Crop title="TCE — última página" src={tce3} box={TCE_CROP} alt="Última página do TCE (exemplo)">
                <Sig box={SIG_STUDENT_TCE} color="blue" />
                <Zone kind="hl" box={COMPANY_TCE} tag="Representante legal" />
                <Sig box={SIG_COMPANY_TCE} color="black" delay={0.5} />
                <Stamp kind="red" box={[44, 68.2, 17]} delay={2.1}>
                  EMPRESA EXEMPLO LTDA
                  <br />
                  CNPJ 11.222.333/0001-44
                </Stamp>
                <Zone kind="fatec" box={FATEC_TCE} tag="Fatec — deixe em branco" />
              </Crop>
            )}
            {pae && (
              <Crop title="PAE — última página" src={pae2} box={PAE_CROP} alt="Última página do PAE (exemplo)">
                <Sig box={SIG_STUDENT_PAE} color="blue" />
                <Zone kind="hl" box={COMPANY_PAE} tag="Supervisor" />
                <Stamp kind="red" box={[16, 73.6, 17]} delay={1.9}>
                  EMPRESA EXEMPLO LTDA
                  <br />
                  CNPJ 11.222.333/0001-44
                </Stamp>
                <Stamp kind="round" box={[36.5, 73, 10.5]} delay={2.4}>
                  SUELI
                  <br />
                  SUPERVISORA
                  <br />
                  ANALISTA
                </Stamp>
                <Sig box={SIG_SUPERVISOR_PAE} color="black" delay={0.5} />
                <Zone kind="fatec" box={FATEC_PAE} tag="Fatec — deixe em branco" />
              </Crop>
            )}
          </div>
        </Scene>
        <Scene>
          <p className="doc-title">O supervisor rubrica ao lado da sua rubrica</p>
          <Thumbs tce={tce} pae={pae} who="supervisor" />
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 4 */}
      <Step id="g4" n={4} title="Entregue na Secretaria Acadêmica da Fatec">
        <p>
          Leve tudo junto, de uma vez. Entregue o quanto antes, de preferência alguns dias antes da data de início do
          estágio: a Fatec ainda precisa assinar.
        </p>
        <Scene>
          <div className="deliver">
            <Counter policy={tce} />
            <ul className="bring" aria-label="O que levar">
              {[
                tce && '3 vias do TCE, assinadas e rubricadas por você e pela empresa',
                pae && '3 vias do PAE, no papel timbrado, assinadas, rubricadas e carimbadas',
                tce && '1 cópia da apólice de seguro',
              ]
                .filter((x): x is string => !!x)
                .map((item, i) => (
                  <li key={item}>
                    <span className="box a-tick" style={d(1.3 + i * 0.5)}>
                      ✓
                    </span>
                    {item}
                  </li>
                ))}
            </ul>
          </div>
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 5 */}
      <Step id="g5" n={5} title="Volte para buscar as suas vias">
        <p>
          A Fatec assina {docs} e você retira as vias na Secretaria Acadêmica <strong>a partir de 5 dias úteis</strong>{' '}
          depois da entrega. Sábado, domingo e feriado não contam.
        </p>
        <Scene>
          <p className="doc-title">Exemplo: entrega numa quarta-feira</p>
          <Calendar />
        </Scene>
        <p>
          Das 3 vias de cada documento: <strong>1 fica com a Fatec</strong>, <strong>1 é sua</strong> (guarde bem) e{' '}
          <strong>1 você entrega na empresa</strong>.
        </p>
        <Scene>
          <Copies />
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 6 */}
      <Step id="g6" n={6} title="Confira no sistema">
        <p>
          Quando o coordenador registrar a entrega, a situação {caseId ? 'aqui' : 'na página do seu processo'} muda para
          “Assinado”. As horas do seu estágio começam a contar quando o TCE e o PAE estão assinados (nunca antes da data
          de início do TCE).
        </p>
        <Scene>
          <div className="mock">
            {tce && <StatusRow label="Termo de Compromisso de Estágio (TCE)" delay={1.4} />}
            {pae && <StatusRow label="Plano de Atividades de Estágio (PAE)" delay={tce ? 2.2 : 1.4} />}
          </div>
        </Scene>
      </Step>

      <p className="doubt">Ficou com alguma dúvida? Procure o coordenador de estágio.</p>

      <details>
        <summary>Dúvidas comuns</summary>
        <dl>
          <dt>Posso começar a trabalhar antes de entregar os papéis?</dt>
          <dd>Não. O estágio só pode começar depois que o TCE estiver assinado por você, pela empresa e pela Fatec.</dd>
          <dt>Perdi ou estraguei uma via. E agora?</dt>
          <dd>
            Baixe e imprima de novo: o documento sai igual ao aprovado (só a data do TCE muda para a do dia). Se as outras
            vias já estavam assinadas, o mais seguro é refazer as 3, para todas ficarem iguais.
          </dd>
          <dt>A empresa quer mudar alguma coisa (horário, datas, valor, supervisor).</dt>
          <dd>
            Não altere o papel. Avise o coordenador de estágio: ele devolve o documento para correção, você ajusta no
            sistema e envia de novo para análise.
          </dd>
          <dt>Com quem eu falo?</dt>
          <dd>Com o coordenador de estágio, para qualquer dúvida.</dd>
        </dl>
      </details>
    </section>
  )
}

// ------------------------------------------------------------------ posições (% da página)
const TCE_CROP: CropBox = [11, 91, 56.5, 74]
const PAE_CROP: CropBox = [11, 92, 43.5, 87]
const STUDENT_TCE: Box = [15, 58.3, 22.5, 10.2]
const COMPANY_TCE: Box = [38.3, 58.3, 24.5, 10.2]
const FATEC_TCE: Box = [63.3, 58.3, 25.2, 14.5]
const STUDENT_PAE: Box = [50.2, 45.6, 39.1, 8.6]
const COMPANY_PAE: Box = [14.4, 45.6, 35.8, 39.8]
const FATEC_PAE: Box = [50.2, 54.3, 39.1, 31.1]
const SIG_STUDENT_TCE: Box = [17, 58.8, 18, 5]
const SIG_COMPANY_TCE: Box = [41, 58.6, 17, 5]
const SIG_STUDENT_PAE: Box = [61, 49.6, 20, 3.8]
const SIG_SUPERVISOR_PAE: Box = [20, 79.5, 20, 4.5]

function Thumbs({ tce, pae, who }: { tce: boolean; pae: boolean; who: 'student' | 'supervisor' }) {
  return (
    <PageThumbs
      who={who}
      pages={[
        ...(tce
          ? [
              { src: tce1, label: 'TCE pág. 1', rubricate: true },
              { src: tce2, label: 'TCE pág. 2', rubricate: true },
              { src: tce3, label: 'TCE pág. 3', rubricate: false },
            ]
          : []),
        ...(pae
          ? [
              { src: pae1, label: 'PAE pág. 1', rubricate: true, gap: tce },
              { src: pae2, label: 'PAE pág. 2', rubricate: false },
            ]
          : []),
      ]}
    />
  )
}

function PolicySheet() {
  return (
    <svg viewBox="0 0 92 124" width="92" className="policy" aria-hidden="true">
      <rect x="1" y="1" width="90" height="122" fill="#fff" stroke="#c9cdd3" />
      <rect x="12" y="14" width="68" height="8" fill="#1f4fa0" />
      <g fill="#c9cdd3">
        <rect x="12" y="32" width="68" height="4" />
        <rect x="12" y="42" width="60" height="4" />
        <rect x="12" y="52" width="66" height="4" />
        <rect x="12" y="62" width="50" height="4" />
        <rect x="12" y="80" width="68" height="4" />
        <rect x="12" y="90" width="58" height="4" />
      </g>
      <text x="46" y="114" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1f4fa0">
        APÓLICE
      </text>
    </svg>
  )
}

const DAYS: [wd: string, big: string, label: ReactNode, kind: 'give' | 'biz' | 'off' | 'go'][] = [
  ['Qua', '📄', 'Você entrega', 'give'],
  ['Qui', '1', 'dia útil', 'biz'],
  ['Sex', '2', 'dias úteis', 'biz'],
  ['Sáb', '–', 'não conta', 'off'],
  ['Dom', '–', 'não conta', 'off'],
  ['Seg', '3', 'dias úteis', 'biz'],
  ['Ter', '4', 'dias úteis', 'biz'],
  ['Qua', '5 ✓', <><strong>a partir daqui</strong> pode retirar</>, 'go'],
]

/** Ordem de cada dia útil na contagem (atraso da animação). */
const DAY_ORDER = DAYS.map((_, i) => DAYS.slice(0, i + 1).filter(([, , , k]) => k === 'biz' || k === 'go').length)

function Calendar() {
  return (
    <div className="cal">
      {DAYS.map(([wd, big, label, kind], i) => {
        const counted = kind === 'biz' || kind === 'go'
        return (
          <div key={i} className={`day ${kind}${counted ? ' a-day' : ''}`} style={counted ? d(0.4 * DAY_ORDER[i]) : undefined}>
            <div className="wd">{wd}</div>
            <div className="big">{big}</div>
            <div className="lbl">{label}</div>
          </div>
        )
      })}
    </div>
  )
}

function Copies() {
  const sheets: [n: number, x: number, delay: number][] = [
    [1, -140, 0.3],
    [2, 0, 0.9],
    [3, 140, 1.5],
  ]
  return (
    <svg viewBox="0 0 360 170" className="copies" role="img" aria-label="As 3 vias: uma para a Fatec, uma para você, uma para a empresa">
      <g transform="translate(40 112)">
        <path d="M-30 20 V-6 L0 -24 L30 -6 V20 Z" fill="#b20000" />
        <rect x="-8" y="2" width="16" height="18" fill="#fff" />
        <text y="44" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">
          Fatec
        </text>
      </g>
      <g transform="translate(180 112)">
        <circle cy="-12" r="11" fill="#1f4fa0" />
        <path d="M-20 20 Q-20 0 0 0 Q20 0 20 20 Z" fill="#1f4fa0" />
        <text y="44" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">
          Você
        </text>
      </g>
      <g transform="translate(320 112)">
        <path d="M-30 20 V-4 L-14 -14 V-4 L2 -14 V-4 L18 -14 V-24 H30 V20 Z" fill="#5f6b7a" />
        <text y="44" textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">
          Empresa
        </text>
      </g>
      {sheets.map(([n, x, delay]) => (
        <g key={n} className="a-fly" style={{ '--x': `${x}px`, '--y': '18px', ...d(delay) } as CSSProperties}>
          <g transform="translate(160 8)">
            <rect width="40" height="50" fill="#fff" stroke="#9aa3ad" />
            <text x="20" y="30" textAnchor="middle" fontSize="10" fontWeight="700" fill="#b20000">
              Via {n}
            </text>
          </g>
        </g>
      ))}
    </svg>
  )
}
