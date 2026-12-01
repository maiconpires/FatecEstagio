import { Link } from 'react-router'
import rp1 from './img/rp-1.jpg'
import rp2 from './img/rp-2.jpg'
import { Counter, Crop, Hand, Printer, Scene, Sig, Stack, Stamp, StatusRow, Step, Thumbs, Trail, Zone, type CropBox } from './guideParts.tsx'
import { d, useMotion, type Box } from './guideUtils.ts'
import './guides.css'

type Props = {
  /** Na página do relatório: link para baixar o relatório do aluno. */
  caseId?: string
  reportId?: string
  /** Título do quadro (h2); a página pública usa o próprio h1. */
  heading?: boolean
}

/**
 * Passo a passo ilustrado da parte no papel depois da aprovação do Relatório Parcial (spec §8,
 * "Entrega do Relatório Parcial em papel", 2026-12-01): 1 via em papel comum, assinaturas e
 * rubricas do aluno e do supervisor, carimbos, entrega na Secretaria (a via fica com a Fatec)
 * e o registro do relatório assinado pelo coordenador.
 */
export function PartialReportGuide({ caseId, reportId, heading = true }: Props) {
  const motion = useMotion()
  const reportLink =
    caseId && reportId ? <Link to={`/aluno/processos/${caseId}/relatorios/${reportId}`}>página do relatório</Link> : 'página do relatório, no sistema'
  const steps: [string, string][] = [
    ['p1', 'Imprimir'],
    ['p2', 'Assinar e rubricar'],
    ['p3', 'Supervisor'],
    ['p4', 'Entregar'],
    ['p5', 'Conferir no sistema'],
  ]

  return (
    <section className={`card guide-ill${motion ? ' motion' : ''}`}>
      {heading && <h2>O que fazer agora: imprimir, assinar e entregar</h2>}
      <p>
        {caseId ? 'O relatório foi aprovado pelo coordenador de estágio. ' : 'Depois que o coordenador de estágio aprova o relatório parcial, '}
        {caseId ? 'Falta' : 'falta'} a parte no papel. Siga os passos abaixo, na ordem.
      </p>

      <Trail steps={steps} />

      {/* ---------------------------------------------------------------- 1 */}
      <Step id="p1" n={1} title="Baixe e imprima" note="(1 via, em papel comum)">
        <ul>
          <li>
            Baixe o relatório na {reportLink} e imprima <strong>1 via</strong>, com todas as páginas. Pode ser em papel
            comum: não precisa do papel timbrado da empresa.
          </li>
        </ul>
        <Scene>
          <div className="print-row">
            <Printer copies={1} />
            <div className="what">
              <div>
                <Stack src={rp1} alt="Primeira página do relatório parcial (exemplo)" />
                <b>Relatório parcial</b>
                <span className="count">1 via</span>
                <span className="small">todas as páginas, papel comum</span>
              </div>
            </div>
          </div>
          <div className="right-wrong">
            <div className="rw ok">
              <span className="ico">✓</span>
              <span>
                Achou um erro? <strong>Não imprima</strong>: fale com o coordenador de estágio. Ele devolve o relatório para
                você corrigir no sistema.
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
      <Step id="p2" n={2} title="Assine e rubrique você" note="(com caneta)">
        <ul>
          <li>Na última página, assine no quadro “Estagiário — Identificação e assinatura”.</li>
          <li>
            <strong>Rubrique</strong> (faça a sua rubrica, uma assinatura abreviada) em todas as outras páginas, menos na
            página das assinaturas.
          </li>
        </ul>
        <Scene caption="Onde você assina. A imagem é do modelo real, com dados fictícios.">
          <div className="crops">
            <Crop title="Relatório parcial — última página" src={rp2} box={RP_CROP} alt="Última página do relatório parcial (exemplo)">
              <Zone kind="hl" box={STUDENT} tag="Você assina aqui" />
              <Sig box={SIG_STUDENT} color="blue" delay={0.5} />
            </Crop>
          </div>
        </Scene>
        <Scene caption="Sua rubrica vai no canto de baixo de cada página.">
          <p className="doc-title">Rubrica: em todas as páginas, menos a das assinaturas</p>
          <Thumbs pages={PAGES} who="student" />
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 3 */}
      <Step id="p3" n={3} title="Leve ao supervisor do estágio na empresa">
        <ul>
          <li>
            No quadro “Empresa”, o <strong>supervisor</strong> escreve à mão a data da declaração (“plano definido em”),
            assina e coloca o <strong>carimbo da empresa com CNPJ</strong> e o <strong>carimbo dele</strong>.
          </li>
          <li>O supervisor também rubrica todas as outras páginas, menos a página das assinaturas, como você fez.</li>
          <li>
            O espaço da Fatec fica em branco: “Coordenador de estágios — Parecer”. Não assine nem escreva nele.
          </li>
          <li>Se a empresa não tem carimbo com CNPJ, pergunte ao coordenador de estágio como fazer antes de entregar.</li>
          <li>Antes de sair da empresa, confira: nenhuma página pode ficar sem rubrica, e a última precisa da data, das duas assinaturas e dos carimbos.</li>
        </ul>
        <Scene caption="Data, assinatura e carimbos da empresa. A área listrada é da Fatec: fica em branco.">
          <div className="crops">
            <Crop title="Relatório parcial — última página" src={rp2} box={RP_CROP} alt="Última página do relatório parcial (exemplo)">
              <Sig box={SIG_STUDENT} color="blue" />
              <Zone kind="hl" box={COMPANY} tag="Supervisor" />
              <Hand at={DATE} delay={0.3}>
                31/07/2027
              </Hand>
              <Stamp kind="red" box={[15, 71.5, 17]} delay={2.4}>
                EMPRESA EXEMPLO LTDA
                <br />
                CNPJ 11.222.333/0001-44
              </Stamp>
              <Stamp kind="round" box={[35.5, 71, 10.5]} delay={2.9}>
                SUELI
                <br />
                SUPERVISORA
                <br />
                ANALISTA
              </Stamp>
              <Sig box={SIG_SUPERVISOR} color="black" delay={1} />
              <Zone kind="fatec" box={FATEC} tag="Fatec — deixe em branco" />
            </Crop>
          </div>
        </Scene>
        <Scene>
          <p className="doc-title">O supervisor rubrica ao lado da sua rubrica</p>
          <Thumbs pages={PAGES} who="supervisor" />
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 4 */}
      <Step id="p4" n={4} title="Entregue na Secretaria Acadêmica da Fatec">
        <p>
          Entregue assim que estiver tudo assinado. A via fica com a Fatec: <strong>não há nada para retirar depois</strong>.
          Antes de entregar, tire uma foto ou uma cópia de todas as páginas e guarde para você.
        </p>
        <Scene>
          <div className="deliver">
            <Counter policy={false} />
            <ul className="bring" aria-label="O que levar">
              {[
                '1 via do relatório, assinada e rubricada por você e pelo supervisor',
                'Carimbos da empresa e do supervisor e a data da declaração na última página',
                'Uma foto ou cópia guardada com você',
              ].map((item, i) => (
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
      <Step id="p5" n={5} title="Confira no sistema">
        <p>
          Quando o coordenador registrar a entrega, a situação do relatório {caseId ? 'aqui' : 'na página do seu processo'}{' '}
          muda para “Assinado”. Para o estágio ser encerrado no fim, todos os relatórios parciais aprovados precisam estar
          assinados e entregues.
        </p>
        <Scene>
          <div className="mock">
            <StatusRow label="Relatório parcial nº 1" delay={1.4} after="Assinado ✓" />
          </div>
        </Scene>
      </Step>

      <p className="doubt">Ficou com alguma dúvida? Procure o coordenador de estágio.</p>

      <details>
        <summary>Dúvidas comuns</summary>
        <dl>
          <dt>Achei um erro depois de imprimir. E agora?</dt>
          <dd>
            Não corrija à caneta. Fale com o coordenador de estágio: enquanto o relatório assinado não foi registrado, ele pode devolver
            o relatório para você corrigir no sistema e enviar de novo.
          </dd>
          <dt>Perdi ou estraguei a via.</dt>
          <dd>Baixe e imprima de novo: o relatório sai igual ao aprovado. Depois colha de novo as assinaturas e os carimbos.</dd>
          <dt>Preciso fazer outro relatório parcial?</dt>
          <dd>
            Cada relatório cobre no máximo 6 meses. Se o seu estágio continua, a página do processo avisa quando chegar a hora
            de preparar o próximo.
          </dd>
          <dt>Com quem eu falo?</dt>
          <dd>Com o coordenador de estágio, para qualquer dúvida.</dd>
        </dl>
      </details>
    </section>
  )
}

// ------------------------------------------------------------------ posições (% da página)
const RP_CROP: CropBox = [11, 96, 41.5, 85]
const STUDENT: Box = [55.8, 43.4, 39.4, 8.7]
const COMPANY: Box = [11.9, 43.4, 44, 39.8]
const FATEC: Box = [55.8, 52.1, 39.4, 31.1]
const SIG_STUDENT: Box = [63, 47.6, 19, 3.6]
const SIG_SUPERVISOR: Box = [17, 78, 20, 4.5]
const DATE: [number, number] = [12.8, 53.2]

const PAGES = [
  { src: rp1, label: 'Pág. 1', rubricate: true },
  { src: rp2, label: 'Pág. 2', rubricate: false },
]
