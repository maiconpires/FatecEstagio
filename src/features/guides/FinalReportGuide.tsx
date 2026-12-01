import { Link } from 'react-router'
import { CASE_STATUS_LABEL } from '../cases/annex.ts'
import av1 from './img/av-1.jpg'
import av3 from './img/av-3.jpg'
import rf1 from './img/rf-1.jpg'
import rf2 from './img/rf-2.jpg'
import rf3 from './img/rf-3.jpg'
import rf4 from './img/rf-4.jpg'
import rf5 from './img/rf-5.jpg'
import rf6 from './img/rf-6.jpg'
import { Counter, Crop, Hand, Printer, Scene, Sig, Stack, Stamp, StatusRow, Step, Thumbs, Trail, Zone, type CropBox } from './guideParts.tsx'
import { d, useMotion, type Box } from './guideUtils.ts'
import './guides.css'

type Props = {
  /** Na página do relatório final: link para o processo (onde se baixa a avaliação). */
  caseId?: string
  /** Título do quadro (h2); a página pública usa o próprio h1. */
  heading?: boolean
}

/**
 * Passo a passo ilustrado da parte no papel depois da aprovação do Relatório Final (spec §8,
 * "Entrega do Relatório Final em papel", 2026-12-02): 1 via encadernada, rubricada em todas as
 * folhas pelo aluno e pelo supervisor, acompanhada da Avaliação de Desempenho (papel timbrado,
 * assinada e carimbada pela empresa, solta: não é encadernada com o relatório); o coordenador registra o relatório
 * final assinado e a avaliação e encerra o estágio.
 */
export function FinalReportGuide({ caseId, heading = true }: Props) {
  const motion = useMotion()
  const processLink = caseId ? <Link to={`/aluno/processos/${caseId}`}>página do processo</Link> : 'página do seu processo'
  const steps: [string, string][] = [
    ['f1', 'Imprimir'],
    ['f2', 'Assinar e rubricar'],
    ['f3', 'Supervisor'],
    ['f4', 'Encadernar e entregar'],
    ['f5', 'Conferir no sistema'],
  ]

  return (
    <section className={`card guide-ill${motion ? ' motion' : ''}`}>
      {heading && <h2>O que fazer agora: imprimir, assinar e entregar</h2>}
      <p>
        {caseId ? 'O relatório final foi aprovado pelo coordenador de estágio. ' : 'Depois que o coordenador de estágio aprova o relatório final, '}
        {caseId ? 'Falta' : 'falta'} a parte no papel: o relatório vai <strong>junto com a Avaliação de Desempenho</strong>, que o
        seu supervisor preenche. Siga os passos abaixo, na ordem. Leva alguns dias, então comece logo.
      </p>

      <Trail steps={steps} />

      {/* ---------------------------------------------------------------- 1 */}
      <Step id="f1" n={1} title="Baixe e imprima" note="(1 via do relatório e a avaliação)">
        <ul>
          <li>
            <strong>Relatório final</strong>: baixe na página do relatório e imprima <strong>1 via</strong>, com todas as
            páginas. Baixe no dia em que for imprimir: as datas da capa e do fim do documento são as do download.
          </li>
          <li>
            <strong>Avaliação de Desempenho do Estagiário</strong>: baixe na {processLink}, no quadro “Avaliação de desempenho
            e encerramento”. Ela precisa ser impressa no <strong>papel timbrado da empresa</strong> (o papel com o nome e o
            logotipo dela): mande o arquivo para a empresa imprimir ou peça folhas timbradas. Imprima 1 via.
          </li>
        </ul>
        <Scene>
          <div className="print-row">
            <Printer copies={1} />
            <div className="what">
              <div>
                <Stack src={rf1} alt="Capa do relatório final (exemplo)" />
                <b>Relatório final</b>
                <span className="count">1 via</span>
                <span className="small">todas as páginas</span>
              </div>
              <div>
                <Stack src={av1} alt="Primeira página da avaliação de desempenho (exemplo)">
                  <span className="letterhead a-fade" style={d(2.6)}>
                    <i />
                    EMPRESA
                    <br />
                    EXEMPLO
                  </span>
                </Stack>
                <b>Avaliação de desempenho</b>
                <span className="count">1 via</span>
                <span className="small">no papel timbrado da empresa</span>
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
      <Step id="f2" n={2} title="Rubrique e assine você" note="(com caneta)">
        <ul>
          <li>
            <strong>Relatório final</strong>: <strong>rubrique todas as folhas</strong> (faça a sua rubrica, uma assinatura
            abreviada), inclusive a última.
          </li>
          <li>
            <strong>Avaliação de Desempenho</strong>: na última página, assine no quadro “Estagiário — Identificação e
            assinatura”.
          </li>
        </ul>
        <Scene caption="Sua rubrica vai no canto de baixo de cada folha do relatório.">
          <p className="doc-title">Rubrica: em todas as folhas do relatório final</p>
          <Thumbs pages={RF_PAGES} who="student" />
        </Scene>
        <Scene caption="Onde você assina a avaliação. A imagem é do modelo do sistema, com dados fictícios.">
          <div className="crops">
            <Crop title="Avaliação de desempenho — última página" src={av3} box={AV_CROP} alt="Última página da avaliação de desempenho (exemplo)">
              <Zone kind="hl" box={STUDENT} tag="Você assina aqui" />
              <Sig box={SIG_STUDENT} color="blue" delay={0.5} />
            </Crop>
          </div>
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 3 */}
      <Step id="f3" n={3} title="Leve ao supervisor do estágio na empresa">
        <ul>
          <li>
            No <strong>relatório final</strong>, o supervisor <strong>rubrica todas as folhas</strong>, ao lado da sua rubrica.
          </li>
          <li>
            Na <strong>Avaliação de Desempenho</strong>, ele preenche à mão: a letra de cada critério (I, R, B ou O), as
            marcações, os comentários, as expectativas e, no termo de encerramento, se o estágio foi aprovado ou reprovado.
          </li>
          <li>
            No quadro “Empresa” da última página, escreve a data da declaração, assina e coloca o{' '}
            <strong>carimbo da empresa com CNPJ</strong> e o <strong>carimbo dele</strong> (com a identificação).
          </li>
          <li>Se a empresa não tem carimbo com CNPJ, pergunte ao coordenador de estágio como fazer antes de entregar.</li>
          <li>
            Os espaços da Fatec ficam em branco: o “Aceite do supervisor da Fatec Mococa” no relatório e o “Coordenador de
            estágios — Parecer” na avaliação. Não assine nem escreva neles.
          </li>
        </ul>
        <Scene>
          <p className="doc-title">O supervisor rubrica ao lado da sua rubrica</p>
          <Thumbs pages={RF_PAGES} who="supervisor" />
        </Scene>
        <Scene caption="O supervisor marca a letra de cada critério da avaliação (I, R, B ou O).">
          <div className="crops">
            <Crop title="Avaliação de desempenho — primeira página" src={av1} box={AV_P1_CROP} alt="Critérios da avaliação de desempenho (exemplo)">
              {LETTERS.map(([at, letter], i) => (
                <Hand key={i} at={at} delay={0.3 + i * 0.5}>
                  {letter}
                </Hand>
              ))}
            </Crop>
          </div>
        </Scene>
        <Scene caption="Data, assinatura e carimbos da empresa. As áreas listradas são da Fatec: ficam em branco.">
          <div className="crops">
            <Crop title="Avaliação de desempenho — última página" src={av3} box={AV_CROP} alt="Última página da avaliação de desempenho (exemplo)">
              <Sig box={SIG_STUDENT} color="blue" />
              <Zone kind="hl" box={COMPANY} tag="Supervisor" />
              <Hand at={DATE} delay={0.3}>
                31/07/2027
              </Hand>
              <Sig box={SIG_SUPERVISOR} color="black" delay={1} />
              <Stamp kind="red" box={[17, 62.3, 17]} delay={2.4}>
                EMPRESA EXEMPLO LTDA
                <br />
                CNPJ 11.222.333/0001-44
              </Stamp>
              <Stamp kind="round" box={[36.5, 61.8, 10.5]} delay={2.9}>
                SUELI
                <br />
                SUPERVISORA
                <br />
                ANALISTA
              </Stamp>
              <Zone kind="fatec" box={FATEC_AV} tag="Fatec — deixe em branco" />
            </Crop>
            <Crop title="Relatório final — última página" src={rf6} box={RF_CROP} alt="Última página do relatório final (exemplo)">
              <Zone kind="fatec" box={FATEC_RF} tag="Fatec — deixe em branco" />
            </Crop>
          </div>
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 4 */}
      <Step id="f4" n={4} title="Encaderne e entregue na Secretaria Acadêmica da Fatec">
        <p>
          Com tudo rubricado, assinado e carimbado, <strong>encaderne o relatório final</strong> (encadernação simples).
          Leve a via encadernada junto com a avaliação de desempenho e entregue na Secretaria Acadêmica, de uma vez. A via{' '}
          <strong>fica com a Fatec</strong>: antes de entregar, tire uma foto ou uma cópia de todas as páginas e guarde para
          você.
        </p>
        <p className="notice">
          <strong>Atenção:</strong> só o <strong>relatório final</strong> é encadernado. A{' '}
          <strong>avaliação de desempenho</strong> (com o termo de encerramento) <strong>não entra na encadernação</strong>:
          ela vai <strong>solta</strong>, junto com o relatório, na hora da entrega. Não grampeie, não costure e não ponha a
          avaliação dentro da capa do relatório.
        </p>
        <Scene>
          <div className="deliver">
            <Counter policy={false} />
            <ul className="bring" aria-label="O que levar">
              {[
                '1 via do relatório final, encadernada, rubricada por você e pelo supervisor',
                'Avaliação de desempenho (com o termo de encerramento), solta, sem encadernar, em papel timbrado, assinada e carimbada pela empresa',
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
      <Step id="f5" n={5} title="Confira no sistema">
        <p>
          Quando a Fatec receber os papéis, o coordenador registra o <strong>relatório final como “Assinado”</strong> e o
          resultado da avaliação de desempenho. Depois disso ele <strong>encerra o estágio</strong> com o parecer final, e a
          situação do seu processo muda para “{CASE_STATUS_LABEL.completed}”. Daí em diante nada mais é alterado.
        </p>
        <Scene>
          <div className="mock">
            <StatusRow label="Relatório final" delay={1.4} />
            <StatusRow label="Seu estágio" delay={2.4} before={CASE_STATUS_LABEL.active} after={`${CASE_STATUS_LABEL.completed} ✓`} />
          </div>
        </Scene>
      </Step>

      <p className="doubt">Ficou com alguma dúvida? Procure o coordenador de estágio.</p>

      <details>
        <summary>Dúvidas comuns</summary>
        <dl>
          <dt>Preciso entregar a avaliação junto com o relatório?</dt>
          <dd>
            Sim. O relatório final só é aceito acompanhado da Avaliação de Desempenho do Estagiário, preenchida, assinada e
            carimbada pela empresa, em papel timbrado.
          </dd>
          <dt>Achei um erro depois de imprimir. E agora?</dt>
          <dd>
            Não corrija à caneta. Fale com o coordenador de estágio: ele pode devolver o relatório para você corrigir no
            sistema e enviar de novo.
          </dd>
          <dt>Perdi ou estraguei uma via.</dt>
          <dd>Baixe e imprima de novo: o relatório sai igual ao aprovado (só as datas mudam para as do dia). Depois colha de novo as rubricas.</dd>
          <dt>Posso encadernar a avaliação de desempenho junto com o relatório?</dt>
          <dd>
            Não. Encaderne só o relatório final. A avaliação de desempenho, que tem o termo de encerramento, vai solta, junto
            com o relatório, na entrega.
          </dd>
          <dt>O supervisor quer assinar o relatório, mas não tem linha para isso.</dt>
          <dd>No relatório ele só rubrica as folhas. A assinatura e os carimbos dele vão na avaliação de desempenho.</dd>
          <dt>Com quem eu falo?</dt>
          <dd>Com o coordenador de estágio, para qualquer dúvida.</dd>
        </dl>
      </details>
    </section>
  )
}

// ------------------------------------------------------------------ posições (% da página)
const AV_CROP: CropBox = [11, 92, 10, 76]
const AV_P1_CROP: CropBox = [11, 96, 53, 93]
const RF_CROP: CropBox = [11, 92, 10, 52]
const COMPANY: Box = [15.4, 33.6, 35.6, 39.8]
const STUDENT: Box = [51, 33.6, 39.4, 8.7]
const FATEC_AV: Box = [51, 42.4, 39.4, 31]
const FATEC_RF: Box = [14, 41.3, 75, 8.3]
const SIG_STUDENT: Box = [61, 38.2, 20, 3.3]
const SIG_SUPERVISOR: Box = [22, 50.5, 20, 4.5]
const DATE: [number, number] = [16.4, 43.6]
// letra de cada critério, na coluna da esquerda da tabela da 1ª página: [esquerda, topo] em %
const LETTERS: [[number, number], string][] = [
  [[17.6, 56], 'B'],
  [[17.6, 61.2], 'O'],
  [[17.6, 66.3], 'B'],
  [[17.6, 71.7], 'O'],
  [[17.6, 77], 'O'],
  [[17.6, 82.2], 'B'],
  [[17.6, 87.7], 'O'],
]

const RF_PAGES = [rf1, rf2, rf3, rf4, rf5, rf6].map((src, i) => ({ src, label: i === 0 ? 'Capa' : `Pág. ${i + 1}`, rubricate: true }))
