# Templates de documentos (docgen)

Templates `.docx` usados pelo `docxtemplater` (T014) para gerar os documentos de estágio
no navegador. **Não edite estes arquivos à mão**: eles são gerados a partir dos modelos
oficiais em `SDD/Documentação Oficial de estágio da fatec mococa/` por

```
npm run build:templates      # scripts/build-templates.mjs
```

O script troca cada campo de formulário do Word (content control) por uma tag
`{campo}`, conferindo o texto de exemplo de cada campo. Se a Fatec publicar um modelo
novo com campos em outra ordem ou quantidade, o script falha em vez de gerar um template
errado. Todo o resto (cláusulas, formatação, tabelas e a proteção de formulário do
Word) fica idêntico ao oficial. `src/lib/docgen/templates.test.ts` preenche cada
template com dados fictícios e confere as tags, o texto oficial e que não sobrou nenhum
texto de exemplo.

| Template | Modelo oficial | Quando usar (RN-TCE-01/02) |
|---|---|---|
| `tce-anexo-a.docx` | Anexo A | não obrigatório, remunerado |
| `tce-anexo-b.docx` | Anexo B | obrigatório, remunerado |
| `tce-anexo-c-cnpj.docx` | Anexo C – CNPJ | obrigatório, não remunerado, concedente PJ |
| `tce-anexo-c-cpf.docx` | Anexo C – CPF | obrigatório, não remunerado, concedente pessoa física |
| `tce-anexo-c-crea.docx` | Anexo C – CREA | obrigatório, não remunerado, concedente com registro no CREA |
| `pae-anexo-a1.docx` | Anexo A1 – PAE | junto com qualquer TCE |
| `relatorio-parcial.docx` | Relatório de Atividades Parcial | a cada período de até 6 meses |
| `relatorio-final.docx` | Relatório Final de Estágio | encerramento |
| `avaliacao-desempenho.docx` | Avaliação de Desempenho do Estagiário | acompanha o relatório final |
| `equivalencia-ficha.docx` | Processo de Equivalência a Estágio Supervisionado | equivalência, com a decisão |
| `equivalencia-declaracao.docx` | Comprovante de Vínculo Empregatício – Declaração | equivalência, para a empresa/contador assinar |
| `tatce.docx` | *reconstruído* (sem modelo oficial) | Termo Aditivo: prorrogação |
| `rtce.docx` | *reconstruído* (sem modelo oficial) | Rescisão antes do término |

Todos os valores são **texto já formatado** (datas `dd/mm/aaaa`, dinheiro `1.200,00`):
quem formata é o docgen. Campo sem valor é erro de geração (constitution §7). Para um
campo que deve ficar em branco para preenchimento à mão, o docgen passa o traço do
modelo (`__/___/___`).

## TCE (anexos A, B e C)

| Tag | Conteúdo | Origem prevista |
|---|---|---|
| `concedente_nome` | razão social / nome da concedente (aparece 2×: abertura e assinatura) | `companies.legal_name` |
| `concedente_documento` | nº do CNPJ, CPF ou CREA (o rótulo já vem no template da variante) | `companies.tax_id_value` |
| `concedente_endereco` | endereço completo | `companies` |
| `representante_nome`, `representante_cargo`, `representante_cpf` | representante legal | `companies` |
| `estagiario_nome`, `estagiario_rg` | nome **civil** (nunca o social — ver item 5 abaixo) | `student_snapshot` (RN-IMP-08) |
| `estagiario_endereco`, `estagiario_cidade` | | `student_snapshot` (dados complementares) |
| `curso` | nome **oficial** do curso (ver mapeamento abaixo) | `student_snapshot.course` mapeado |
| `horario_inicio`, `horario_fim`, `intervalo_inicio`, `intervalo_fim` | `08h00` | `tce_documents` |
| `jornada_ultimo_dia` | `6ª feira` ou `sábado` (texto "de 2ª a …") | `tce_documents` |
| `horas_semanais` | `30 (trinta)` — número + extenso | `tce_documents.weekly_hours` |
| `vigencia_inicio`, `vigencia_fim` | `01/02/2027` | `tce_documents` |
| `bolsa_valor`, `bolsa_extenso` | **só A e B**: `1.200,00`, `mil e duzentos reais` | `tce_documents.monthly_stipend` |
| `apolice_numero`, `seguradora` | | `tce_documents` |
| `local_assinatura`, `data_dia`, `data_mes`, `data_ano` | `Mococa/SP`, `25`, `janeiro`, `2027` | data da geração |
| `unidade_coordenador_nome`, `unidade_coordenador_cpf`, `unidade_coordenador_email` | bloco de assinatura da Fatec | configuração da instituição (não editável pelo usuário) |

## PAE (Anexo A1)

| Tag | Origem prevista |
|---|---|
| `estagiario_ra`, `estagiario_nome`, `curso`, `semestre` | `student_snapshot` |
| `estagiario_endereco`, `estagiario_bairro`, `estagiario_cep`, `estagiario_cidade`, `estagiario_uf`, `estagiario_telefone`, `estagiario_email` | `student_snapshot` (dados complementares + roster) |
| `concedente_nome`, `concedente_endereco`, `concedente_bairro`, `concedente_cep`, `concedente_cidade`, `concedente_uf`, `concedente_telefone`, `concedente_email`, `concedente_site` | `companies` |
| `setor_estagio`, `supervisor_nome`, `supervisor_cargo`, `supervisor_telefone`, `supervisor_email` | `pae_documents` |
| `marca_obrigatorio`, `marca_nao_obrigatorio` | `' X '` em um, `'   '` no outro (`internship_cases.is_mandatory`) |
| `periodo_previsto_inicio`, `periodo_previsto_fim`, `periodo_real_inicio`, `periodo_real_fim` | `pae_documents` |
| `bolsa_valor`, `bolsa_extenso` | `tce_documents` (não remunerado: `—`) |
| `horario_inicio`, `horario_fim`, `intervalo_inicio`, `intervalo_fim`, `jornada_ultimo_dia` | `tce_documents` |
| `atividades[]` → `atividade`, `descricao`, `resultado`, `periodo` | `pae_documents.schedule_items` — a linha do cronograma se repete por item |
| `data_definicao_plano` | `pae_documents` |

O parecer do coordenador no PAE ("( ) Aprovado ( ) Reprovado…") continua como no
modelo, para preenchimento e assinatura à mão; o parecer digital fica no sistema (T017).

## Relatório de Atividades Parcial

| Tag | Origem |
|---|---|
| `estagiario_nome`, `estagiario_ra`, `curso` | `partial_reports.student_snapshot` (nome civil; curso pelo de-para) |
| `semestre` | `partial_reports.student_period` (`4º` ou `2º ano`) |
| `horas`, `periodo_inicio`, `periodo_fim` | `partial_reports` |
| `contratacao`, `cronograma`, `preparacao`, `dificuldades`, `conhecimentos`, `novas_ferramentas`, `outros_comentarios` | textos livres (`outros_comentarios` vazio → `—`) |
| `atividades[]` → `numero`, `atividade`, `comentario` | `partial_reports.activities` — a 1ª linha numerada da tabela se repete por item |
| `concedente_nome` | `tce_documents.company_snapshot` |

A data da declaração da empresa fica `__/___/___` no template (preenchida à mão).

## Relatório Final

| Tag | Origem |
|---|---|
| `curso`, `estagiario_nome`, `estagiario_ra`, `semestre` | `final_reports.student_snapshot` / `student_period` |
| `concedente_nome` | `tce_documents.company_snapshot` |
| `setor_estagio`, `supervisor_nome`, `supervisor_cargo` | `pae_documents` (aprovado) |
| `coordenador_curso` | `final_reports.course_coordinator_name` (digitado) |
| `periodo_inicio`, `periodo_fim`, `total_horas` | início válido do processo, `period_end`, `total_hours` |
| `mes_ano`, `local_assinatura`, `data_dia`, `data_mes`, `data_ano` | data da geração (`DEZEMBRO/2027`, `Mococa/SP`, `20`, `dezembro`, `2027`) |
| `historico_empresa`, `produtos`, `objetivos`, `politica_missao`, `setor_economico`, `funcoes_area`, `disciplinas`, `equipamentos`, `outras_descricoes`, `atividades`, `sugestoes`, `conclusao` | seções de `final_reports` (`outras_descricoes` vazio → `—`) |

**Organograma**: o campo de imagem do Word sai do template, mas o desenho de exemplo
fica, com `wp:docPr name="Organograma"`; o docgen troca a imagem pela enviada
(`replacePicture`, cabendo em 16 × 20 cm, sem distorcer). O "Aceite do supervisor da
Fatec Mococa" e sua data ficam em branco, para preencher à mão.

## Avaliação de Desempenho

Preenchida à mão pelo supervisor. O docgen só preenche:

| Tag | Origem |
|---|---|
| `estagiario_ra`, `estagiario_nome`, `curso`, `semestre` | relatório final aprovado (`student_snapshot`, `student_period`) |
| `setor_estagio`, `supervisor_nome` | PAE aprovado |
| `periodo_inicio`, `periodo_fim`, `total_horas` | início válido e término/horas do relatório final (Termo de Encerramento) |
| `concedente_nome` | cópia do TCE (rodapé) |
| `espaco_comentarios`, `espaco_expectativas` | linhas em branco para escrever à mão |

As 12 letras, as 4 marcações S/N e o "aprovado / reprovado" do termo ficam em branco.

## Equivalência

Ficha (`equivalencia-ficha.docx`): `estagiario_nome`, `estagiario_ra`, `curso`,
`semestre`, os 8 itens `x_ctps`, `x_contrato_social`, `x_declaracao`, `x_mei`,
`x_contrato_servicos`, `x_autonomo`, `x_rpa`, `x_relatorio_final` (marcados pelos
anexos), `observacoes`, `local_assinatura`, `data_dia`, `data_mes`, `data_ano`; bloco da
decisão (sem campos no modelo, trocado por parágrafo): `x_total`, `x_parcial`,
`horas_restantes` ("___" fora da parcial), `x_nao`, `motivo`. A linha de local/data e a
assinatura do coordenador ficam para o papel.

Declaração (`equivalencia-declaracao.docx`): `estagiario_nome`, `estagiario_rg`,
`vinculo`, `admissao`, `funcao`, `periodo_inicio`, `periodo_fim`, laço `atividades`
(`numero`, `descricao`; as 5 linhas do modelo viram de 2 a 20), `assinante_nome`,
`assinante_funcao`; data e carimbos (`data_*`, `carimbo_*`) saem em branco para quem
assina.

## Termo Aditivo (TATCE) e Rescisão (RTCE) — reconstruídos

Não há modelo oficial: o texto foi reconstruído a partir da **estrutura** dos exemplares
reais em `Convencional/obs/` (nenhum dado pessoal deles é usado) e montado em
`scripts/build-templates.mjs` (`COMPOSED`) sobre a página do TCE Anexo B (A4, Arial 10).
**Precisam ser validados pela coordenação antes do uso real** (T040).

TATCE (`tatce.docx`): `titulo` (nº do aditivo + modalidade do anexo), `concedente_nome`,
`concedente_qualificacao`, `concedente_documento`, `concedente_endereco`,
`representante_nome`, `representante_cpf`, `estagiario_nome`, `estagiario_cpf`,
`curso`, `tce_assinado_em`, `objeto`, `vigencia_inicio`, `vigencia_fim`; seções
`{#tem_apolice}` (`clausula_apolice`, `apolice_numero`, `seguradora`) e
`{#tem_retificacao}` (`clausula_retificacao`, `retificacao_titulo`, laço `valores` com
`rotulo`, `valor`, `extenso`, `sufixo`); `clausula_ratificacao`, `clausula_integracao`,
`local_assinatura`, `data_extenso`, `unidade_coordenador_nome`. As cláusulas opcionais
somem quando vazias e a numeração segue contínua.

RTCE (`rtce.docx`): `local_assinatura`, `data_extenso`, `rescisao_data`,
`tce_assinado_em`, `concedente_nome`, `concedente_documento_rotulo`,
`concedente_documento`, `estagiario_nome`, `estagiario_rg`, `curso`, `estagiario_ra`,
`x_clt`, `x_empresa`, `x_matricula`, `x_estudante` (um deles "X"),
`unidade_coordenador_nome`.

## Divergências e pendências encontradas nos modelos oficiais

Os modelos oficiais prevalecem (CLAUDE.md); estes pontos foram mantidos como estão e
ficam registrados para a coordenação:

1. Título de todos os TCEs cita "Lei nº **11.778**/08"; a lei do estágio é a 11.788/08
   (as cláusulas citam corretamente 11.788).
2. Anexo C – CPF: "inscrita no CNPJ sob o 62.823.257/0120-26" (falta "nº" — nos outros
   anexos há).
3. **Nome do curso**: o modelo lista os nomes oficiais (Agronegócio, Análise e
   Desenvolvimento de Sistemas, Gestão da Tecnologia da Informação, Gestão de Recursos
   Humanos, Gestão Empresarial, Sistemas para Internet), mas o SIGA usa siglas e
   variações (`ANÁLISE E DESENV. DE SISTEMAS`, `ADS AMS`, `GESTAO RH`,
   `SIST.INTERNET (ANUAL)`…). De-para em `officialCourseName()`
   (`src/features/tce/tceDocument.ts`); `ADS AMS` vira Análise e Desenvolvimento de
   Sistemas. Curso fora da tabela bloqueia a geração.
4. O PAE pede dados que o `data-model.md` ainda não tinha (bairro/CEP/cidade/UF/
   telefone/e-mail/site da concedente, setor do estágio e dados do supervisor) — o
   data-model foi atualizado para a T010.
5. Nome do estagiário: **decidido em 2026-11-25 — documentos usam o nome civil**
   (`student_snapshot.full_name`), nunca o nome social. O nome social segue valendo nas
   telas do sistema (spec §8).
6. Endereço da concedente: o modelo diz "situada **à rua** {endereço}". O docgen tira
   um "Rua"/"R." do começo do endereço digitado (para não sair "à rua Rua das Flores");
   avenidas, rodovias etc. saem como digitadas ("à rua Avenida Central, 5").
7. Intervalo: o modelo tem fixo "com intervalo das refeições das {início} às {fim}",
   mas o intervalo é opcional (spec §8, 2026-11-27). Sem intervalo, o texto do modelo é
   mantido e os horários saem como `--h--` (TCE e PAE).
8. Relatório Parcial: o rodapé de assinaturas é cópia do PAE ("DECLARAÇÃO: plano
   definido em …" e "PARECER: plano ( ) Aprovado"). Mantido como está; a data da
   declaração sai em branco para a empresa preencher.
9. Relatório Parcial: "Este relatório é composto por **2** páginas rubricadas pelo
   supervisor" é texto fixo, mas o relatório gerado pode ter mais páginas conforme os
   textos e as atividades.
10. Avaliação de Desempenho: o rodapé de assinaturas também é cópia do PAE
    ("plano definido em", "PARECER: plano"); a data da declaração sai em branco. A
    linha "Nome da empresa:" da identificação não tem campo no modelo (o documento é
    impresso em papel timbrado da empresa) e foi mantida assim.
11. TATCE/RTCE (reconstruídos): o exemplar do aditivo cita a lei como "11.778/08" no
    título (mesmo erro do TCE oficial) e "11.788/08" na cláusula da apólice; o modelo
    reconstruído usa **11.788/08** nos dois. O exemplar da rescisão vem em papel
    timbrado da empresa; o reconstruído não tem timbre (a concedente pode imprimir no
    dela). O bloco "Professor Responsável" do aditivo traz o Coordenador de Unidade de
    `institution_settings`, como no TCE.
12. TCE (anexos A, B e C), tabela de assinaturas: o modelo traz só o nome do
    estagiário e, na coluna da concedente, o campo "CONCEDENTE DE ESTÁGIO (nome
    completo/ carimbo e assinatura)". A pedido da coordenação (spec §8, 2026-11-28),
    o docgen imprime o nome do estagiário com "ESTAGIÁRIO" embaixo e o nome do
    **representante legal** (`representante_nome`) com "CONCEDENTE DE ESTÁGIO" embaixo
    (`addSignatureLabels` em `scripts/build-templates.mjs`).
13. Declaração de vínculo: o modelo é escrito para empresa ("é funcionário(a) desta
    empresa", "Responsável pelo estágio na empresa", nota final pedindo a carteira de
    trabalho). Para sócio sai "sócio(a)"; para MEI, em que quem assina é o contador,
    sai "microempreendedor(a) individual (MEI) cliente desta empresa" e "Contador
    responsável (carimbo com CRC)". A nota final do modelo foi mantida. A validar com a
    coordenação.
14. Ficha de equivalência: o bloco da decisão começa com "Coordenador de Estágios:"
    mas a assinatura é do Coordenador de Curso (observações da coordenação). Mantido
    como no modelo; o sistema registra a decisão do coordenador de estágio (RN-EQ-01).
