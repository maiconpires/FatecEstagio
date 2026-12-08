# Exportador de alunos do SIGA

Gera o CSV (e, opcionalmente, o ZIP de fotos) que o Administrador importa em
**Importar alunos** (`spec.md` §5.1 e §8, T009e/T009f).
O SIGA não tem essa exportação pronta, então o script `siga-exporter.js` percorre o
**Catálogo de Alunos da Unidade** e lê a ficha de cada aluno.

## Como usar (a cada semestre)

1. Entre no SIGA (`https://siga.cps.sp.gov.br/fatec/`) com um usuário da secretaria.
2. Abra **Pessoal → Alunos → Catálogo de Alunos da Unidade**.
3. Abra o console do navegador (**F12 → Console**), cole o conteúdo inteiro de
   `siga-exporter.js` e tecle **Enter**. Na primeira vez, o Chrome pede para você
   digitar `allow pasting`. Feche o console se quiser.
4. No painel **Exportar alunos (SIGA)** (canto inferior direito):
   - marque os **cursos** (links *todos* / *nenhum*);
   - escolha a **situação** (padrão: *Em Curso*);
   - **Incluir fotos (ZIP separado)**: vem marcado;
   - **Baixar os arquivos ao terminar**: baixa o CSV e, se houver fotos, o ZIP. O
     Chrome pode pedir permissão para "baixar vários arquivos";
   - clique **Iniciar**. O painel mostra o curso e a página atuais, o total de
     alunos e fotos lidos, o tempo e a contagem por curso. Leva ~1 s por aluno sem
     fotos e ~2 s com fotos: todos os cursos (~900 alunos) levam de 17 a 30 min.
5. Não use a aba do SIGA enquanto a exportação roda. **Parar** interrompe; depois,
   **Baixar CSV** e **Baixar fotos** salvam o que já foi lido (`…-parcial-…`).
6. Os arquivos se chamam `siga-alunos-<situação>-AAAA-MM-DD.csv` e
   `siga-fotos-<situação>-AAAA-MM-DD.zip`. Alunos com erro aparecem no painel (RA e
   motivo) e não entram no CSV. Falha só na foto não descarta o aluno: ele vai no CSV
   sem foto e aparece na lista "foto(s) com erro".
7. No FatecEstagio, entre como admin → **Importar alunos** → envie o CSV e, no campo
   **Fotos (opcional)**, o ZIP. As fotos sobem ao confirmar a importação.

Se a página do SIGA recarregar, o painel volta sozinho. Ele só funciona no Catálogo
de Alunos da Unidade; em outras telas, mostra um aviso. O **×** fecha o exportador.
Para colar de novo, basta repetir o passo 3: a instância anterior é encerrada.

Sem painel, pelo console:
`sigaExport.run({ courseIds: ['24'], situacao: '1', autoDownload: false, withPhotos: true })`,
depois `sigaExport.download()` e `sigaExport.downloadPhotos()`. Os ids
são os `value` dos selects *Curso* e *Situação* do SIGA.

## O que o script faz

- Para cada curso escolhido, com a situação escolhida: filtra, volta à primeira página
  (o SIGA mantém a página anterior ao refiltrar) e percorre todas as páginas da lista
  (50 por página).
- Para cada aluno, dispara o mesmo evento do clique no nome, mas intercepta o
  redirecionamento e lê a ficha via `fetch`, sem sair da lista. Confere se o RA da
  ficha é o mesmo da linha.
- **Só lê.** Nunca aciona os botões de salvar, excluir, inativar, reativar, enviar
  e-mail ou resetar senha que existem nessas telas.

## Colunas geradas

`RA;Nome;Nome Social;CPF;Nascimento;Nacionalidade;Naturalidade;Sexo;RG/RNE;Email Institucional;Email1;Email2;Telefone1;Telefone2;Curso`

- **Email Institucional**: o e-mail CPS (`@aluno.cps.sp.gov.br`). O `@fatec.sp.gov.br`
  não é exportado. É o **único e-mail de login do aluno** e é obrigatório na
  importação (aluno sem ele é recusado).
- **Email1/Email2**: os dois primeiros e-mails pessoais cadastrados. Os demais são
  ignorados. São só contato: não dão acesso ao sistema.
- **Telefone1/Telefone2**: os dois primeiros telefones, no formato `(DD) número`, como
  estão no SIGA.
- **Semestre/Período**: não é exportado, porque o SIGA não mostra o semestre atual de
  forma direta (pendência em `spec.md` §8).

O arquivo é UTF-8 com BOM e usa `;` como separador. **Não abra e salve de novo no
Excel antes de importar**: o Excel tira os zeros à esquerda de CPF e RG.

## Fotos

- A lista do Catálogo mostra o ícone `…/image//<CHAVE>.ICS.JPG` (ou `.ICS.PNG`). O
  script troca pelo **original** `<CHAVE>.JPG`/`.PNG` (de ~110 a 400 px) e, se ele
  falhar ou passar de 1 MB, usa a miniatura `<CHAVE>.TMB.<ext>` (120×120). Aluno sem
  foto aparece no SIGA como `…/image//padrao.jpg` e fica sem foto no ZIP.
- Só entram JPEG e PNG de até 1 MB, reconhecidos pelos bytes do arquivo (a miniatura
  `.TMB.PNG` do SIGA é, na verdade, JPEG). Como garantia extra, uma imagem idêntica em
  5 ou mais alunos é tratada como placeholder e descartada.
- O ZIP tem um arquivo `<RA>.jpg` (ou `.png`) por aluno, sem compressão (JPEG e PNG
  já são comprimidos). As fotos têm em média ~65 KB: cerca de 900 alunos dão uns
  60 MB. A exportação com fotos leva ~2 s por aluno.

## Privacidade

O CSV tem CPF, RG, nascimento e contatos de todos os alunos, e o ZIP tem a foto de
todos (LGPD). Depois de importar, apague os dois. Eles nunca devem ser versionados: o
`.gitignore` já bloqueia `siga-alunos-*.csv` e `siga-fotos-*.zip`. No sistema, as
fotos ficam num bucket privado, visíveis só ao próprio aluno, ao Coordenador de Estágio
do curso e ao admin.

## Se o SIGA mudar

O script depende dos IDs GeneXus das telas `acd_alunocatalogounidade_pes.aspx`
(lista) e `acd_alunocatalogounidade_tab.aspx` (ficha), por exemplo
`span_W0026W0012vPRO_PESSOALDOCSCPF` e os grids `W0026W0012Grid2ContainerDataV`
(e-mails) e `Grid3` (telefones). Se uma coluna vier vazia para todos os alunos,
confira esses IDs na ficha com o inspetor (F12). Se nenhuma foto for encontrada,
confira o `<img>` dentro de `span_vPRO_PESSOALFOTO_0001` na lista e ajuste
`photoUrls()` no script.
