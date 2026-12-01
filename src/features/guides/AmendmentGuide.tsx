import { Link } from 'react-router'
import type { TaxIdType } from '../cases/annex.ts'
import { fmtDate } from '../tce/tceData.ts'
import tatce1 from './img/tatce-1.jpg'
import tatce2 from './img/tatce-2.jpg'
import { Calendar, Copies, Counter, Crop, PolicySheet, Printer, Scene, Sig, Stack, Stamp, StatusRow, Step, Thumbs, Trail, Zone, type CropBox } from './guideParts.tsx'
import { d, useMotion, type Box } from './guideUtils.ts'
import './guides.css'

type Props = {
  /** Na página do aditivo: link para o processo. */
  caseId?: string
  /** Término da vigência em vigor (ISO): o aditivo precisa estar assinado até ele. */
  deadline?: string
  /** O aditivo traz apólice nova? Sem a informação (página pública), o texto fica condicional. */
  newPolicy?: boolean
  /** Concedente sem CNPJ: aviso sobre o carimbo. */
  taxIdType?: TaxIdType
  /** Título do quadro (h2); a página pública usa o próprio h1. */
  heading?: boolean
}

/**
 * Passo a passo ilustrado da parte no papel depois da aprovação do Termo Aditivo (spec §8,
 * "Entrega do Termo Aditivo em papel", 2026-12-01): mesmo caminho do TCE (3 vias, rubricas,
 * Secretaria Acadêmica, retirada a partir de 5 dias úteis), com o prazo do término em vigor.
 */
export function AmendmentGuide({ caseId, deadline, newPolicy, taxIdType, heading = true }: Props) {
  const motion = useMotion()
  const policy = newPolicy !== false
  const until = deadline ? fmtDate(deadline) : null
  const steps: [string, string][] = [
    ['a1', 'Imprimir'],
    ['a2', 'Assinar e rubricar'],
    ['a3', 'Empresa'],
    ['a4', 'Entregar'],
    ['a5', 'Retirar as vias'],
    ['a6', 'Conferir no sistema'],
  ]

  return (
    <section className={`card guide-ill${motion ? ' motion' : ''}`}>
      {heading && <h2>O que fazer agora: imprimir, assinar e entregar</h2>}
      <p>
        {caseId ? 'O termo aditivo foi aprovado pelo coordenador de estágio. ' : 'Depois que o coordenador de estágio aprova o termo aditivo, '}
        {caseId ? 'Falta' : 'falta'} a parte no papel. Siga os passos abaixo, na ordem. Leva alguns dias, então comece logo.
      </p>
      <p className="notice">
        <strong>Atenção ao prazo:</strong> o termo aditivo precisa estar assinado por todos (você, a empresa e a Fatec){' '}
        {until ? (
          <>
            até <strong>{until}</strong>, o término atual do seu estágio
          </>
        ) : (
          <>antes de acabar a vigência atual do estágio</>
        )}
        . Depois dessa data não dá mais para prorrogar.
      </p>

      <Trail steps={steps} />

      {/* ---------------------------------------------------------------- 1 */}
      <Step id="a1" n={1} title="Baixe e imprima">
        <ul>
          <li>
            <strong>Termo aditivo</strong>: baixe na {caseId ? 'página do termo aditivo (esta página)' : 'página do termo aditivo, no sistema,'}{' '}
            e imprima <strong>3 vias</strong> (3 cópias completas, com todas as páginas). Baixe no dia em que for imprimir: a
            data no fim do documento é a data do download.
          </li>
          {policy && (
            <li>
              <strong>Cópia da nova apólice de seguro</strong>
              {newPolicy === undefined && ' (só se o aditivo informar uma apólice nova)'}: imprima 1 cópia.
            </li>
          )}
        </ul>
        <Scene>
          <div className="print-row">
            <Printer />
            <div className="what">
              <div>
                <Stack src={tatce1} alt="Primeira página do termo aditivo (exemplo)" />
                <b>Termo aditivo</b>
                <span className="count">3 vias</span>
                <span className="small">todas as páginas</span>
              </div>
              {policy && (
                <div>
                  <PolicySheet />
                  <b>Nova apólice</b>
                  <span className="count">1 cópia</span>
                  <span className="small">{newPolicy ? 'a informada no aditivo' : 'só se a apólice mudou'}</span>
                </div>
              )}
            </div>
          </div>
          <div className="right-wrong">
            <div className="rw ok">
              <span className="ico">✓</span>
              <span>
                Achou um erro? <strong>Não imprima</strong>: fale com o coordenador de estágio. Ele devolve o termo aditivo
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
      <Step id="a2" n={2} title="Assine e rubrique você" note="(com caneta, nas 3 vias)">
        <ul>
          <li>Na página das assinaturas, assine na linha em cima de “ESTAGIÁRIO(A)” e do seu nome.</li>
          <li>
            <strong>Rubrique</strong> (faça a sua rubrica, uma assinatura abreviada) em todas as outras páginas, menos na
            página das assinaturas.
          </li>
        </ul>
        <Scene caption="Onde você assina. A imagem é do modelo do sistema, com dados fictícios.">
          <div className="crops">
            <Crop title="Termo aditivo — página das assinaturas" src={tatce2} box={CROP} alt="Página das assinaturas do termo aditivo (exemplo)">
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
      <Step id="a3" n={3} title="Leve à empresa para assinar e carimbar" note="(as 3 vias)">
        <ul>
          <li>
            O <strong>representante legal</strong> (a pessoa informada no documento) assina na linha em cima de “CONCEDENTE DE
            ESTÁGIO” e coloca o carimbo da empresa.
          </li>
          <li>
            O <strong>supervisor</strong> do estágio rubrica todas as outras páginas, menos a página das assinaturas, como
            você fez.
          </li>
          {taxIdType && taxIdType !== 'cnpj' && (
            <li>
              Se a concedente não tem carimbo com CNPJ (pessoa física ou profissional com CREA), pergunte ao coordenador de
              estágio como fazer antes de entregar.
            </li>
          )}
          <li>
            A linha “PROFESSOR RESPONSÁVEL” (Coordenador de Unidade) é da Fatec: fica em branco. Não assine nem escreva nela.
          </li>
          <li>Antes de sair da empresa, confira as 3 vias: nenhuma pode ficar sem assinatura, rubrica ou carimbo.</li>
        </ul>
        <Scene caption="Assinatura e carimbo da empresa. A área listrada é da Fatec: fica em branco.">
          <div className="crops">
            <Crop title="Termo aditivo — página das assinaturas" src={tatce2} box={CROP} alt="Página das assinaturas do termo aditivo (exemplo)">
              <Sig box={SIG_STUDENT} color="blue" />
              <Zone kind="hl" box={COMPANY} tag="Representante legal" />
              <Sig box={SIG_COMPANY} color="black" delay={0.5} />
              <Stamp kind="red" box={[62, 18.6, 17]} delay={2.1}>
                EMPRESA EXEMPLO LTDA
                <br />
                CNPJ 11.222.333/0001-44
              </Stamp>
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
      <Step id="a4" n={4} title="Entregue na Secretaria Acadêmica da Fatec">
        <p>
          Leve tudo junto, de uma vez. Entregue o quanto antes, com vários dias de folga antes{' '}
          {until ? <>de <strong>{until}</strong></> : 'do término atual do estágio'}: a Fatec ainda precisa assinar.
        </p>
        <Scene>
          <div className="deliver">
            <Counter policy={policy} />
            <ul className="bring" aria-label="O que levar">
              {[
                '3 vias do termo aditivo, assinadas e rubricadas por você e pela empresa',
                policy && `1 cópia da nova apólice de seguro${newPolicy === undefined ? ' (se a apólice mudou)' : ''}`,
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
      <Step id="a5" n={5} title="Volte para buscar as suas vias">
        <p>
          A Fatec assina o termo aditivo e você retira as vias na Secretaria Acadêmica <strong>a partir de 5 dias úteis</strong>{' '}
          depois da entrega. Sábado, domingo e feriado não contam.
        </p>
        <Scene>
          <p className="doc-title">Exemplo: entrega numa quarta-feira</p>
          <Calendar />
        </Scene>
        <p>
          Das 3 vias: <strong>1 fica com a Fatec</strong>, <strong>1 é sua</strong> (guarde junto com o TCE) e{' '}
          <strong>1 você entrega na empresa</strong>.
        </p>
        <Scene>
          <Copies />
        </Scene>
      </Step>

      {/* ---------------------------------------------------------------- 6 */}
      <Step id="a6" n={6} title="Confira no sistema">
        <p>
          Quando o coordenador registrar o termo aditivo assinado, a situação dele muda para “Assinado”, o processo passa a{' '}
          “Prorrogado” e o estágio passa a valer até o novo término. Você acompanha{' '}
          {caseId ? <Link to={`/aluno/processos/${caseId}`}>na página do seu processo</Link> : 'na página do seu processo'}.
        </p>
        <Scene>
          <div className="mock">
            <StatusRow label="Termo aditivo nº 1" delay={1.4} />
          </div>
        </Scene>
      </Step>

      <p className="doubt">Ficou com alguma dúvida? Procure o coordenador de estágio.</p>

      <details>
        <summary>Dúvidas comuns</summary>
        <dl>
          <dt>Posso continuar o estágio depois do término atual sem o termo aditivo assinado?</dt>
          <dd>
            Não. Para continuar, o termo aditivo precisa estar assinado por você, pela empresa e pela Fatec antes de o
            término atual passar.
          </dd>
          <dt>Não vai dar tempo de assinar até o término. E agora?</dt>
          <dd>Procure o coordenador de estágio o quanto antes. Não coloque data retroativa nem altere o documento.</dd>
          <dt>Perdi ou estraguei uma via.</dt>
          <dd>
            Baixe e imprima de novo: o termo aditivo sai igual ao aprovado (só a data muda para a do dia). Se as outras vias
            já estavam assinadas, o mais seguro é refazer as 3, para todas ficarem iguais.
          </dd>
          <dt>A empresa quer mudar alguma coisa (novo término, apólice).</dt>
          <dd>
            Não altere o papel. Avise o coordenador de estágio: ele devolve o termo aditivo para correção, você ajusta no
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
const CROP: CropBox = [11, 94, 8.5, 42]
const COMPANY: Box = [24.5, 17.6, 56, 7]
const STUDENT: Box = [24.5, 25.3, 56, 7.3]
const FATEC: Box = [24.5, 33.1, 56, 7.3]
const SIG_COMPANY: Box = [40, 18.1, 19, 3.4]
const SIG_STUDENT: Box = [41, 25.6, 20, 3.4]

const PAGES = [
  { src: tatce1, label: 'Pág. 1', rubricate: true },
  { src: tatce2, label: 'Pág. 2', rubricate: false },
]
