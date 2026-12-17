# Convenção: CI Defense in Depth — Estratégia de Defesa em Camadas

> Sub-spec referenciada por [AGENTS.md §6](../../../AGENTS.md).
> pt-BR prose, English technical identifiers.

## Objetivo

Drift estrutural (cross-refs quebradas em docs, tsconfigs divergentes,
regras ESLint legadas, extensões faltando em `tsconfig`) **não é capturado
por testes unitários nem por cobertura**: código compila e passa, mas o
monorepo fica progressivamente inconsistente até quebrar um build aleatório.
A estratégia defense-in-depth ataca o problema em **camadas progressivas** —
quanto mais cedo o drift é detectado, menor o custo do feedback loop e menor a
chance de merge de uma regressão estrutural.

São **3 camadas**: pre-push local (dev), preflight CI job (primeiro gate),
quality CI jobs (lint/typecheck/test/coverage, gated).

## As 3 Camadas

### Camada 1 — Pre-push local

`pnpm ci:local` roda a **Camada 2 mais lint, typecheck, unit, cobertura e as
duas suítes e2e** (API e frontend) antes do `git push`. MEDIDO 2026-10-08 de
ponta a ponta (`{ time pnpm ci:local; }`, exit 0, n=3): **22,6 s → 69,5 s,
69,6 s e 74,1 s**; `turbo.json` marca as duas tasks com `cache: false`, então o custo não
encolhe com o tempo. A deliberação está em
[Pendências conhecidas](./ci-defense-in-depth-pendencias.md); script e demais
detalhes em [git-workflow.md §Pre-Push Quality Gate](./git-workflow.md).

⚠️ **As DUAS tasks que rodam contra o banco dependem de `db:generate`**
(`dependsOn: ["db:generate"]`, sem o `^` — a task do MESMO pacote). Sem isso,
`test:e2e` e `test:integration` sobem **em paralelo** com o `db:generate` que o
`typecheck` dispara, e o import de `@prisma/client` encontra o client ausente ou
sendo escrito: o e2e morre na COLETA (`Class extends value undefined is not a
constructor or null`, 19 arquivos de spec caídos de uma vez) — e a falha não é do
código sob teste.

**MEDIDO 2026-11-17**, com o client do Prisma apagado do disco:

```bash
rm -rf node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client
pnpm turbo run typecheck test:e2e --filter=@projeto/api
```

- **sem** o `dependsOn`: `Test Files 19 failed (19)` — o `test:e2e` tinha
  começado antes do `db:generate` terminar;
- **com** o `dependsOn`: `Test Files 19 passed (19)` e `Tasks: 7 successful, 7
  total` — o mesmo comando, o mesmo estado do disco.

⚠️ **E A DEPENDÊNCIA É QUALIFICADA COM O PACOTE** (`@projeto/api#db:generate`),
e não a mesma de dentro do pacote (`db:generate`).

MEDIDO 2026-11-17: o `@projeto/web` **não tem** `db:generate` (só o `@projeto/api`
tem Prisma), e o turbo **pula** a task inexistente — a dry-run mostra
`cmd: <NONEXISTENT>` e não há erro. Com a dependência simples, a invariante
que este texto declara ("o `db:generate` não pode correr em paralelo com o
e2e") **não valeria para o e2e do WEB** — e é o e2e do web que sobe a API
(`apps/web/e2e/global-setup.ts` → `subirApi` → importa `@prisma/client`).

Com a dependência qualificada, a dry-run mostra:

```
@projeto/api#db:generate            cmd=prisma generate
@projeto/web#test:e2e               cmd=playwright test   deps=["@projeto/api#db:generate"]
```

E o mesmo para `@projeto/api#test:e2e` — que continua depending de
`@projeto/api#db:generate` (a sintaxe qualificada não vira ciclo no próprio
pacote).

**O que o HOOK roda é menos que o `ci:local`** — e é proposital: o hook é
rápido, o `ci:local` é lento. `.husky/pre-push` roda `pnpm ci:preflight`
(Camada 2) e `pnpm ci:boot`. O `ci:boot` é a etapa que **sobe a aplicação
local** (API em `tsx src/main.ts` + web em `next dev`, em portas livres) e a
derruba no fim; o veredito é do processo que sobe — `/api/v1/health` 200 com
`checks.database: "ok"` e `/api/health` 200 com `status: "ok"`.

⚠️ **O banco local é pré-requisito e a etapa não o sobe**: sem ele o push é
 barrado com o ponteiro para [`docs/como-rodar.md` §1.1](../../../docs/como-rodar.md).
 É a única regra desta camada que depende do estado da máquina — e ela
 **falha alto**, nunca pula. O e2e não cobre esse buraco: ele sobe a API em
 `tsx` e o web no BUILD de produção, que é outro caminho do `pnpm dev`.

### Camada 2 — Preflight CI job

Workflow `.github/workflows/ci.yml`, job `preflight`. **Primeiro job do
pipeline** — os demais (lint, typecheck, test, coverage) declaram
`needs: preflight` e não rodam se ele falhar. São os checks estruturais
registrados em [`preflight-gates.ts`](../../../.tooling/scripts/ci/preflight-gates.ts)
(`preflight.ts` é o runner, não a lista) — a contagem envelhece, então quem
precisar dela roda
`grep -cE "^\s+name: '" .tooling/scripts/ci/preflight-gates.ts`. Todos vivem em
`.tooling/scripts/ci/` exceto o lint da matriz.

### Camada 3 — Quality CI

Lint, typecheck, test, cobertura **e as duas suítes e2e** (API e frontend).
Roda **apenas se preflight passou**. Aplica as regras funcionais (negócio,
tipos, cobertura 80% por
[cobertura-testes.md §CI Defense in Depth](./cobertura-testes.md)).

## Tabela de Checks

Escopo de todos: **todo `.md` versionado** sob a raiz que o preflight passa
(`docs` **e** `.agents/specs`) — o cabeçalho de `preflight.ts:7` diz "docs e
.agents/specs", e foi ele que pegou o link quebrado desta própria tabela.

| Check | Tipo | Detecta |
|---|---|---|
| `check-doc-refs` | cross-refs | paths relativos quebrados em qualquer `.md` versionado do escopo |
| `check-tsconfig-drift` | tsconfig | extensões/extends divergentes entre tsconfigs |
| `check-eslint-drift` | eslint config | regras duplicadas/legadas em configs ESLint |
| `check-turbo-drift` | turbo pipeline | drift em `turbo.json` (`$schema` ausente, nomes inválidos, `cache:false` com `outputs`) |
| `turbo-redirect-differential` | harness | 18 formas de redirect do parser contra o **turbo real** — o instrumento executa o turbo e compara os dois lados, então um parser que casa e um turbo que não roda não passam juntos. O veredito final (`[ "$div" -eq 0 ]`) é coberto pelo spec |
| `check-package-json-drift` | package.json raiz **+ apps** | scripts canônicos ausentes, `tsx <path>` fantasma, ou `turbo run <task>` que o turbo não resolve — nem no `turbo.json`, nem em pacote algum, nem nos pacotes que o `--filter` alcança. `extraPackageJsonPaths` cobre `apps/{web,api}/package.json` com subset próprio (não exige `ci:preflight` em apps) |
| `check-docker-drift` | docker | `.dockerignore` ausente, `Dockerfile` > 100 linhas, base image sem glibc (distro) ou com major ≠ a de `engines.node` (major) — as duas são guardas separados |
| `check-runbook-drift` | runbook | **3 classes de claim**: (1) script `pnpm` ou chave de env citados em `docs/como-rodar.md` que **não existem em nenhum** `package.json` do workspace; (2) **o nome do container do banco local** — o nome citado em **4 superfícies** tem que ser o mesmo: o runbook §1.1 (a receita, o derrube e o reinício), a constante `CONTAINER_DO_BANCO_LOCAL` do app, a mesma constante do tooling, e o `docker start` que o `.husky/pre-push` imprime quando barra o push (MEDIDO 2026-11-03: as 3 primeiras vivem em 3 comunidades do grafo do `graphify`, sem import que as ligue — o gate lê as 4 como TEXTO); Runbook ausente → `skipped` COM MOTIVO, nunca verde. **Não** detecta o inverso (script que só existe em `apps/*` citado como se fosse da raiz): `scriptsDoWorkspace()` faz união plana de raiz + `apps/*` + `packages/*` e o teste é `!scripts.has(s)`, então o pacote de origem é descartado. MEDIDO 2026-10-20. **A 3ª classe**: uma superfície de CÓDIGO ausente é **erro** (verde por ausência = classe 5), e o runbook **sem** receita `--name` não é erro (repo que usa Postgres local, sem container) — ele só entra na comparação quando declara um. ⚠️ A 3ª classe roda **mesmo com o runbook ausente** (o app e o tooling são código): o `skipped` do runbook é sobre as classes 1 e 2 |
| `check-archive-integrity` | archive | frontmatter canônico de `.agents/runs/archive/*.md` |
| `check-memory-dir-concordance` | retro | segunda declaração do destino do result file, em 6 notações históricas |
| `check-repeticao` | DRY (termo) | termo de domínio declarado em `dry-termos.json` e hardcoded em arquivo de PRODUÇÃO — com `estado: 'ok'`, é erro; com `estado: 'declarado'`, é dívida publicada em ressalva. Mede por ARQUIVO, e não por ocorrência (um literal usado 40× num arquivo só é um arquivo só). O dono do termo e o spec que AFIRMA o valor não são acusados — o literal do spec é o dente dele |
| `check-bloco-duplicado` | DRY (lógica) | bloco de **16+ linhas** repetido em 2+ arquivos de produção. A janela é 16 porque é MEDIDA: com 12, o gate acusaria o markup JSX do formulário — repetição de MARCAÇÃO, não de decisão |
| `check-memory-crystallization` | cristalização | memória do corpus **sem linha nenhuma** no ledger de destinação (fecha o laço DURANTE → DEPOIS); linha do ledger apontando para memória que não existe mais; `citada:` cuja âncora **deixou de estar** no arquivo que ela citava. `pendente:` é **aviso** — dívida declarada, não resolvida. Ledger ausente ou corpus de 0 → **erro**. **Duas metades (issue #149, F4)**: a metade **repo-derivável** (alvo e âncora do ledger contra os arquivos versionados) roda nos **dois** lugares; a metade do **corpus** (evaporação e linha órfã) é **camada 1 local**, porque o corpus vive em `$HOME` — e o runner do CI, sem ele, recebe `skipped` **com motivo** e os erros da metade que roda. Nunca verde: sem corpus o gate não diz ✓ |
| `check-agent-memory-drift` | agents | agent com **mudança de comportamento** e memória (`.agents/memory/<agent>.md`) intocada no mesmo range |
| `check-tooling-typecheck` | typecheck | erro de tipo em **cada** superfície da lista `SUPERFICIES` — `.tooling/scripts/**` **e** `tooling/scripts/**`, as duas na barra de `tsconfig.base.json`; `tsc` != 0 **sem** diagnóstico também é vermelho (issue #46, amplitude 2026-10-08) |
| `review-routing` matrix lint | roteamento | YAML inválido, reviewer inexistente, pattern duplicado, LOC > 300, `blocking: true` casando 0 arquivos |
| `check-branch-up-to-date` | git workflow | demanda que não contém `origin/main` (regra de rebase de [`git-workflow.md`](./git-workflow.md)); "sem ancestral comum" é motivo **diferente** de "atrasada"; rebase **parado em conflito** é vermelho antes de qualquer contagem; base ausente é `skipped`, nunca verde |
| `check-e2e-flow-coverage` | testes | inventário de fluxos de [`e2e-playwright.md`](./e2e-playwright.md) ⇄ cabeçalhos `// FLUXO:` dos specs: meio-cumprido é vermelho nomeando o fluxo; inventário com 0 linhas e diretório de e2e sem spec são **erro**, nunca verde por conjunto vazio. Mede **paridade declarativa** — que os testes passem é a execução (`test:e2e`), outra camada |
| `check-ci-local-e2e` | ci local | `ci:local` que deixou de rodar `test:integration`/`test:e2e`, pacote de e2e fora dos `--filter`, ou `test:e2e` com Playwright sem `pretest:e2e` instalando o browser. Filtro por glob → **aviso** (alcance indeterminado), não erro; workspace ilegível → `skipped` nomeando `pnpm-workspace.yaml`, nunca verde por lista vazia. Mede **fiação declarativa** — não roda suíte nem reconcilia com `ci.yml` |
| `check-ci-local-scope` | ci local | pacote do workspace que **implementa** uma task da invocação `turbo run` e não está nomeado por nenhum `--filter` dela; e `ci:local` sem `tooling:test` (o tooling não implementa task turbo alguma, então a checagem de filtro não o alcança). Complementa `check-ci-local-e2e` na direção oposta: aquele diz que a task roda, este diz que o escopo cobre. Filtro por glob **ou** ausência de filtro → **aviso**; pacote que só **delega** (`turbo run test`) não é acusado; `ci:local` ausente → `medidos: null`, nunca `{…: 0}` |
| `check-test-set-covered` | testes | todo script `test*` declarado roda no `ci:local` ou é exceção **declarada** numa tabela. Vermelho: script declarado e nunca executado, pacote fora do `--filter`, exceção inaplicável, exceção citando script inexistente, zero script `test*`, e `ci:local` ausente. Alias do mesmo comando não é acusado, mas vira **aviso** |
| `check-event-driven` | event-driven | nome canônico e versionado do evento (`<bc>.<agregado>.<ação>.vN`), nome duplicado, evento emitido fora do domínio, domínio importando a infraestrutura, evento sem consumidor na camada `application`, escrita de efeito colateral direto pela camada `application` e segredo no payload. Violação **não declarada** no registro é erro; declarada é advisory; exceção que parou de valer é erro |
| `check-estilizacao-email` | estilo | o token do email (valor inline) contra o `@theme` de `apps/web/app/globals.css` — divergência nomeia o token e os DOIS valores. A leitura é do DONO (`lerTokens()` de `tooling/scripts/contraste-token.ts`), não um parser paralelo |
| `check-tenant-scope-source` | tenancy | o escopo de tenant não vem da rota: `@Param` do mesmo arquivo indo para o escopo, e `request.headers` lido à mão. Corpus **vazio** é vermelho (classe 5), a definição de um helper não conta como chamada, `*.spec.ts` fica fora da contagem, e o resíduo cross-file é contado |
| `check-feature-flag-contract` | feature flags | contrato HTTP do catálogo ⇄ o exemplo do contrato, **nos 2 sentidos**: descrição que mudou no catálogo e não seguiu o contrato, chave que o contrato exemplifica e o catálogo não tem, e a chave que **sai** do catálogo deixando o exemplo para trás — o modo de falha que a primeira direção não pega. Catálogo ou contrato com ZERO chaves é **erro**, não verde |
| `check-doc-size` | docs | teto de **300 linhas** da documentação **viva**: todo `.md` versionado fora das 3 categorias declaradas (`registro-datado` = `docs/superpowers/**` · `artefato-de-execucao` = `.agents/runs/**` · `vendor` = `.agents/skills/graphify/**`). As categorias são a **fonte única** (exportadas do gate). A contagem é o número de linhas que o arquivo tem (`split('\n').length` menos o último elemento vazio — a mesma do `lint-specialist-routing.ts`); `wc -l` conta *newlines* e subestima em 1 os arquivos sem `\n` final. Sem git → `skipped` COM MOTIVO, nunca verde |
| `check-path-alias` | tsconfig | todo alias de `compilerOptions.paths` de **todos** os tsconfigs do repo aponta para um local que **existe**, na forma que o TS aceita o alvo — **arquivo**, **diretório** ou **padrão com `*`** — e com **vários destinos** basta um existir (é o que o TS faz ao tentá-los em ordem). O `*` do ALVO só é slot de substituição quando a **CHAVE** também tem `*`: sem ele o `*` é nome de arquivo, e o TS dá TS2307 (MEDIDO 2026-11-27). O `paths` e o `baseUrl` são os **efetivos** (após o `extends`), e o alvo resolve contra o `baseUrl` efetivo. O tsconfig é lido **como o `tsc` lê** (JSONC: comentário e vírgula final são aceitos) — e JSON inválido de verdade vira `skipped` com motivo, nunca verde por ausência. Não mede alias **não usado** — alias válido e sem import é decisão, não defeito. Tsconfig ausente → `skipped` COM MOTIVO |
| `check-doc-coverage` | docs | **cobertura** de documentação: BC do backend sem `docs/api/<bc>.md`, rota do App Router fora do catálogo `docs/web/rotas.md`, package do workspace sem `packages/<pkg>/README.md`. Mede a **existência** do doc, não o frescor dele — declarado no cabeçalho do gate. A tabela de **exceções declaradas** da convenção `documentacao.md` é lida (unidade → motivo) e reconciliada **nos dois sentidos**; uma exceção que não exclui nada é documentation lie. Corpus vazio → `skipped` COM MOTIVO, nunca verde por conjunto vazio |
| `check-doc-claims` | docs | **claims numéricos** dos docs: o doc tem que **citar** o comando declarado e **afirmar** o valor ao lado dele, e a derivação (o código real) tem que produzir o mesmo número. A derivação é TypeScript — o gate **não executa shell**, porque o registry é versionado e um PR pode editá-lo. A derivação mede **exatamente** o caminho que o comando cita (`dir/*.controller.ts` resolve o glob; um `*.spec.ts` não conta), e o **tying** exige que o caminho medido esteja no comando citado — registry desamarrado é erro. Escopo: os 6 docs de API (18 ocorrências, 8 comandos). Registry ausente → erro; registry vazio → `skipped` COM MOTIVO |
| `check-doc-kit` | docs | **cobertura do kit de documentação moderna**: os 14 itens dos 5 pilares (a matriz é lida da convenção `kit-documentacao.md`, por NOME de coluna) — o doc canônico existe (e, para `familia`, cada arquivo do glob), tem **todas** as âncoras mínimas, o índice do item existe e **cita** o doc, e o specialist e o auditor existem em `.agents/agents/`. Os **condicionais** são medidos nas **três** direções: gatilho dispara → o doc é exigido e a declaração de não-aplicabilidade tem que ter saído; gatilho não dispara → a não-aplicabilidade tem que estar **declarada**. Matriz vazia → erro (verde por conjunto vazio é a classe 5). Mede **cobertura**, não frescor — declarado no cabeçalho do gate |
| `check-feature-flag-portas` | feature flags | as portas declaradas de cada flag (`portas:` na spec da flag) existem no código do controller, **nos 2 sentidos**. `@Post()` sem path casa a rota **raiz** do `@Controller()`, o prefixo do controller vale para rota com path, e cada entrada herda a chave do **seu** bloco — não a do último |
| `check-teeth-count` | dentes | contagem de itens em `PREFLIGHT_CHECKS` (real) vs. matches de `^  - '` no `preflight-gates.ts` (literal) — drift entre o array executado e o array declarado é vermelho nomeando os dois números |
| `check-harness-location` | dentes | todo `check-*.ts` vive em `.tooling/scripts/ci/` (raiz do harness); subdir cria harness órfão e quebra a URL do painel |
| `check-self-firing-guard` | dentes | classe 3 do `guard-classes.md`: o guard cujo único hit é o comentário que o documenta. Para cada guard declarado, o diferencial compara o corpus **com** e **sem** o comentário que o isenta e exige que o `stillFires` caia a zero. Meça com `npx tsx .tooling/scripts/ci/check-self-firing-guard.ts` (saída silenciosa + exit code) — **sem número de achados aqui**: ele envelhece a cada linha nova que cita o termo, e classe 7 é exatamente o claim numérico que ninguém re-mediu |
| `check-harness-owner` | dentes | controle **desligado**: harness sob `.tooling/scripts/ci/` que nenhum runner invoca, e destino declarado sem guard ligado. A lista de destinos é a **união** do que cada guard exporta — não há lista para lembrar de atualizar |
| `check-shell-injection` | shell (#117) | `execSync`/`exec`/`spawnSync` com o comando montado por **concatenação** (template literal com interpolação) — o valor interpolado vai cru para o shell. A implementação usa a **AST** do TypeScript, e não `grep`: um `grep` casaria os comentários que citam o defeito, e um gate que acusa o próprio comentário do conserto é um gate que alguém desliga. `execFileSync` com argv em array, e string/template SEM interpolação, passam |
| `check-version-footers` | versionamento (#126) | os **seis** footers de versão dos docs canônicos divergirem, a versão deles ficar **atrás** da última tag, ou o **conteúdo** de um deles mudar desde a tag sem a versão acompanhar — o rótulo nomeando dois conteúdos. A raiz do #126 era a PROCEDÊNCIA (o handoff do `release-mode.md` nomeava 3 dos 4 arquivos), então a lista dos seis é exportada e presa na spec — uma lista de segurança que ninguém prende é uma lista que alguém encolhe sem querer |
| `check-audit-skills` | skills | **execução** dos passos das skills de auditoria: cada bloco `bash` de cada skill de auditoria precisa estar DECLARADO (`run` ou `skip`, com motivo), e os passos `run` são EXECUTADOS — o gate falha se um deles sair com código de crash, imprimir a marca `✗`, estourar o tempo limite, não produzir nenhuma saída (o modo de falha do F3) ou conter uma primitiva de escrita/rede/infra. Bloco sem declaração é erro: a lista não pode encolher em silêncio (a mesma lição do #126). **As exceções `skip` têm instrumento próprio** (issue #149, F2): o motivo de cada `skip` é reconciliado contra o registro versionado `excecoes-de-skills-audit.json`, e a **âncora** do motivo (o comando que o bloco roda e que faz o skip existir) tem que continuar no corpo do bloco — skip sem entrada, entrada que não casa, âncora que sumiu, motivo que mudou e registro ambíguo são erro |
| `check-openapi-contract` | OpenAPI (#125) | o documento OpenAPI **versionado** divergir do que o código gera, ou não existir. O export escreve num **temporário** (`OPENAPI_OUTPUT_PATH`): um gate que reescreve a spec versionada antes de compará-la compara o arquivo com ele mesmo, e é "verde" sem medir nada |
| `check-teeth-registry` | dentes | as reconciliações que impedem o registro de envelhecer em silêncio: registro de dentes ⇄ preflight, registro → artefato existente, registro ⇄ roteamento (gate sem rota = revisão nunca despachada), e preflight ⇄ **esta tabela** |
| `check-flow-mermaid-sync` | docs/flows | diagramas Mermaid ⇄ a IR que documentam: IR mudou e o `flow.md` ficou velho, `flow.md` editado à mão, IR sem `flow.md`, `flow.md` sem IR (órfão), IR fora do layout `dominio/flow/nome.sequence.json`, e zero IR. **Não** detecta "duas IRs no mesmo diretório" como condição própria: `listSequenceIrs` devolve o ARQUIVO, não o diretório, justamente para matar a dupla contagem. MEDIDO 2026-10-20 |
| `check-agent-routing-coverage` | agents | todo `*.md` em `.agents/agents/` precisa ser referenciado pela matriz `specialist-routing.md` em algum `specialists: [X]` (par: órfão = real sem rota, fantasma = citado sem real) |
| `check-agent-frontmatter` | agents | o **frontmatter do agent canônico** — o arquivo que o Claude Code lê, desde que a pasta `.claude/` saiu do repo ([ADR-0009](../../../docs/adr/0009-pasta-unica-de-tooling-de-ia.md)) — tem que declarar `name` (igual ao nome do arquivo), `description` (é o gatilho) e `tools` (sem ele o subagent herda a pool inteira da conversa). Mede o **conteúdo**, não a existência: a existência da skill é do `check-skill-coverage`, e o roteamento dos agents é do `check-agent-routing-coverage` |
| `check-engines-consistency` | engines | `engines.node` em `apps/*/package.json` deve ser >= versão da raiz; app declarando major mais antigo é vermelho |
| `check-dockerfile-hardening` | docker | apps/*/Dockerfile: FROM com @sha256:... (ou @${ARG} com ARG default = sha256:...) e stage prod com `USER 1001:1001`. docker-compose.yml: service api com `init: true`, services prod (postgres/api/web) com `read_only: true` + `cap_drop: [ALL]` + `security_opt: [no-new-privileges:true]`, top-level `networks:` + cada service com `networks:` explícito (não usar default). .dockerignore: exclui `.env.production*`. Cobre issues 83, 84, 88, 89, 90, 91, 92 |
| `check-dependency-audit` | dependências | advisory **crítica ou alta** de dependência que não está na lista de exceções versionada; exceção cuja verificação (o motivo medido) parou de valer; e a **claim** do total (`advisoriesEsperadas` no arquivo versionado) que declara **mais** advisories do que o `pnpm audit` mede — o que o REGISTRO publica a mais do que a claim declara é **aviso**, não erro (dado externo não é mudança do repo); e a claim **incompleta** (um número que falta) reprova, porque o campo ausente desligava a comparação dele em silêncio |
| `check-ci-action-pinning` | supply-chain | action do CI pinada por **tag** (ponteiro mutável) em vez de SHA |
| `check-docker-healthcheck-binary` | docker (#139) | o `HEALTHCHECK` de um stage chamar um binário que **não existe na imagem daquele stage** — nem é nativo da `node:*`, nem instalado por um `apt-get` do stage ou de um stage de que ele herda. O caso real: o `curl` do probe da api estava instalado só no stage `prod`, e o compose de dev troca o `build.target` para `dev` (que não o tem) — o probe falhava com "not found", a api nunca ficava `healthy` e o `web` não subia |
| `check-migrations-sem-model` | prisma (#134) | uma tabela que as **migrations** criam e que o `schema.prisma` não mapeia — que é a tabela que um `prisma migrate dev` (ou um `prisma migrate diff`) propõe **DERRUBAR**. A regra é unidirecional: model sem tabela é a situação normal de quem escreve o model antes da migration |
| `check-merge-markers` | merge | marcador de conflito de merge **versionado** (`<<<<<<< `, `>>>>>>> `, e o `=======` dentro do bloco) em **todo arquivo de texto versionado**, fora das 2 categorias isentas (`docs/superpowers/**` e `.agents/runs/**`, as mesmas do `check-doc-size`). O texto é o do heurístico do git (byte NULO nos primeiros 8000 bytes ⇒ binário) e a leitura é do **índice E do disco** — é o índice que o `git commit` publica, e é o disco onde mora o conflito não resolvido. O `=======` sozinho NÃO é marcador — é o underline de heading setext do Markdown — e num bloco **truncado** (sem o `>>>>>>> `) ele também não conta. Sem `git ls-files` o gate se declara `skipped` com motivo — verde por ausência é a classe 5 de `guard-classes.md` |
| `check-skill-coverage` | skills | **cobertura da camada de skills**: a skill existe em `.agents/skills/` mas não está indexada no `AGENTS.md` (o índice canônico), não é citada por nenhum agent/workflow/skill (órfã), declara um `Quem invoca` que não a cita de volta (recíproca), não tem wrapper em `.claude/skills/` (invisível para o Claude Code) — ou o índice aponta para uma skill que não existe (fantasma) |
| `check-dependency-drift` | dependências | o MESMO pacote declarado em **versões diferentes** em workspaces diferentes — MEDIDO 2026-11-09: 4 pacotes divergiam (`@types/node`, `tsx`, `typescript`, `vitest`) e o `check-package-json-drift` (que confere os *scripts*) não via nada; duas versões no lockfile significam duas cópias em `node_modules` e cada app typecheca contra a sua. A exceção é versionada e **envelhecida** (pacote que saiu do workspace) reprova |
| `check-dependency-freshness` | dependências | a **idade** da dependência, que o `check-dependency-audit` (advisory) não mede. O `.github/dependabot.yml` afirma que o pnpm tem dono próprio — MEDIDO 2026-11-09: **não existe** `renovate.json`, `.renovaterc` nem `renovate` no `package.json`. A major pendente tem que estar declarada, com motivo, e **não pode envelhecer** (pacote que saiu do workspace, ou faixa que já permite a major, ou **a major que foi adotada** — a faixa já É a major que a pendência diz que não sobe agora; MEDIDO 2026-11-10, com a árvore plantada no `eslint` `^10.14.0`, o gate devolvia `ok=true`). Hermético: o dado vem de um arquivo versionado, gerado por `pnpm run deps:major-scan` |
| `check-action-version-comment` | supply-chain | o **comentário de versão** da action — o que o HumansONS do GitHub mostra ao aprovador. O `check-ci-action-pinning` confere só o formato do SHA. MEDIDO 2026-11-09: o PR #154 do Dependabot subia `pnpm/action-setup` para 6.1.1 e deixava o comentário `# v3` — o CI passava e o humano lia a versão errada. O gate confere o comentário contra a tabela de pins versionada e proíbe a mesma action em SHAs diferentes |
| `check-ci-prisma-client-ready` | ci | todo job que roda `pnpm tooling:test` tem que **gerar o client do Prisma antes** — MEDIDO 2026-11-09 (PR #156): o job `preflight` rodava a suíte sem `db:generate`, e o spec `ambiente-local.spec.ts > o client do repo REAL` mede o client de verdade. O job só passava porque o `cache: pnpm` é chaveado pelo `pnpm-lock.yaml` e o store restaurado já trazia o client gerado — com store limpo (o que acontece na PR que muda a dependência) o job falha. Um job que só passa por causa do cache falha na PR que mais precisa dele || `check-skill-coverage` | skills | **cobertura da camada de skills**: a skill existe em `.agents/skills/` mas não está indexada no `AGENTS.md` (o índice canônico), não é citada por nenhum agent/workflow/skill (órfã), declara um `Quem invoca` que não a cita de volta (recíproca), não é **descobrível** (frontmatter sem `name`/`description`, ou `name` ≠ diretório — é o que o harness lê para achar a skill) — ou o índice aponta para uma skill que não existe (fantasma) |
| `check-workflow-run-continuation` | ci/workflows | comentário dentro de uma **continuação por `\`** num bloco `run:` de `.github/workflows/*.yml` — o shell remove `\`+newline antes de tokenizar e o `#` engole o resto do comando (MEDIDO 2026-12-12 no `deploy.yml` do #221: o `ssh` rodava sem destino, `exit 127`, e `bash -n` devolvia `rc=0`). Não mede `run:` de linha única, nem heredoc, nem o resto do shell; lê o disco |
| `check-pasta-unica` | estrutura | **pasta única de tooling de IA**: reprova se a pasta `.claude/` existir na árvore de trabalho ou estiver versionada no git. Fecha a regra de `AGENTS.md` §1.3 — sem ele, o `.gitignore` a esconderia da `git status` e ninguém veria ela voltar. **Exceção**: a pasta que só tem o `.claude/settings.local.json` (permissão local da máquina, que o Claude Code escreve no projeto — reprovar ela deixaria o pre-push vermelho de quem usa o Claude Code). As pastas dos **outros** vendors (`.cursor/`, `.windsurf/`, `.continue/`) não entram: são criadas de propósito, por receita de `docs/integrations/` |
| `check-pr-review-wired` | processo | **o processo de revisão de PR está ligado**: reprova se o workflow `.github/workflows/pr-review.yml` não existir, se ele **não escutar** `pull_request_review` (é o evento que vira o gate verde — sem ele, publicar a revisão não redesperta o check e ele fica vermelho para sempre), se nenhum passo do job invocar o gate, se o script `pr:review-check` faltar no `package.json` ou apontar para outro path, se a convenção `pr-review.md` não estiver indexada nos **dois** índices (README das convenções e `AGENTS.md` §6), ou se o doc do workflow não estiver listado em `.agents/WORKFLOWS.md`. Fecha a classe 1 do `guard-classes.md` — um gate de PR que roda e **ninguém exige** é condição inalcançável, o mesmo modo de falha que o repo mediu no `review-router` (9 reviewers despachados para um `console.log`) |
| `check-ci-registry-mirror` | ci/workflows | todo passo `docker/setup-buildx-action` puxa o buildkit por `mirror.gcr.io` (`driver-opts`) e espelha o `docker.io` no buildkitd (`buildkitd-config-inline`), e todo job que roda `test:integration`/`test:e2e` declara `TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: mirror.gcr.io/library/` e `RYUK_CONTAINER_IMAGE: mirror.gcr.io/testcontainers/ryuk:<tag>` — MEDIDO 2026-12-16 no PR #233: `quality` e `docker-build-prod` falharam com `toomanyrequests` do Docker Hub (pull anônimo de `postgres:16-alpine` e `moby/buildkit:buildx-stable-1`) em 3 runs seguidas, sem nada errado no PR. O gate acusa se nenhum dos dois for encontrado (não fica inerte) |

> **`check-types.ts` NÃO é um check** e saiu desta tabela: tem um único
> `export interface CheckResult` (`wc -l` = 23) e é importado **só** como
> `import type`. A versão anterior lhe atribuía uma capacidade e um custo que **não
> existem** — a task 3.1 do plano [`guard-classes`](../../../docs/superpowers/plans/2026-10-03-guard-classes.md)
> mediu e corrigiu; a [SKILL](../../skills/ci-defense-in-depth/SKILL.md) já dizia certo ("— não roda").
>
> **A coluna "Custo" foi removida, não corrigida.** Ela somava **16 s**
> (5+3+3+1+2+2) para um preflight medido em **~2,6 s** — e o preflight não
> imprime tempo por check, então nenhum dos números tinha derivação. Somar
> números inventados numa coluna que ninguém consegue reproduzir é a classe 7
> desta demanda; o que dá para medir hoje é o todo, e o todo mudou quando a
> task 4.1 ligou o differential:
> `time pnpm ci:preflight` → **10,84 / 10,77 / 10,78 s** (medido 2026-10-05,
> n=3, com o array completo de checks). O mesmo comando com os 12 checks de
> antes da 4.1 dava **2,62 / 2,64 / 2,62 s** (n=3), e o
> `turbo-redirect-differential.sh` sozinho mede **8,17 / 8,15 / 8,20 s**
> (n=3) — `2,62 + 8,17 = 10,79`, que bate com os 10,78. É essa aritmética que
> a coluna inventada não tinha: um custo que não fecha com o todo não é um
> custo, é uma história.

Todos os checks seguem o template `CheckResult` compartilhado
extraído em commit `59eb083` (refactor que consolidou fixtures herméticas).

## Registro de dentes

> A tabela de dentes (44 linhas: `mutação` / `diferencial` / `controle
> positivo` por gate), a taxonomia dos níveis de prova e os **onze comandos
> de mutação** vivem em
> [`ci-defense-in-depth-dentes.md`](./ci-defense-in-depth-dentes.md) —
> extraídos em 2026-10-16 porque este arquivo passou do teto de 300 linhas de
> [`tamanho-e-revisao.md`](./tamanho-e-revisao.md). O gate
> `check-teeth-registry` reconcilia a tabela **daquele** arquivo com
> `PREFLIGHT_CHECKS`.


## Comando de Verificação

```bash
pnpm ci:local     # camada 1 inteira — pré-requisito de push (AGENTS.md §6)
pnpm ci:preflight # camada 1 reduzida (~10s) — atalho para iterar em docs/tsconfig
```

## Histórico de drift detectado

Só entram aqui rows em que um check **achou** algo; a introdução de um check é TDD ([tdd.md](./tdd.md)) e vive no git.

| PR / commit | Check | Drift | Correção |
|---|---|---|---|
| `df70f5d` | `check-doc-refs` | falsos positivos em code blocks | preflight pula code blocks |
| `4b3d297` | registro de dentes | 3 claims envelhecidos (gate de `check-types`, coluna "Custo", teste com nome de dente e assertion de verde) | corrigidos; ver [Tabela de Checks](#tabela-de-checks) |

## Pendências conhecidas

Vivem no companion [`ci-defense-in-depth-pendencias.md`](./ci-defense-in-depth-pendencias.md). O companion guarda **só o que está ABERTO** — uma pendência que fecha sai para o arquivo irmão [`…-pendencias-fechadas.md`](./ci-defense-in-depth-pendencias-fechadas.md) —, então o ledger cresce sem custar conteúdo a este documento.

## Dívida de controles

Controles que **existem e não rodam** — o oposto da tabela de dentes, que só
lista o que o `preflight` invoca. Declarar a dívida aqui é o que impede a
convenção de publicar uma regra sobre controle desligado enquanto entrega um
controle desligado.

**Nenhuma em aberto (2026-10-05).** A única era o
`turbo-redirect-differential.sh` (B11), fechada na task 4.1. A seção fica, e
vazia de propósito: `check-harness-owner` garante que continue vazia, e um
detector que some junto com a dívida deixa de existir no dia em que ela volta.

## Cross-references

- [git-workflow.md §Pre-Push Quality Gate](./git-workflow.md)
- [cobertura-testes.md §CI Defense in Depth](./cobertura-testes.md)
- [post-merge-release.md](./post-merge-release.md)
- [../../skills/ci-defense-in-depth/SKILL.md](../../skills/ci-defense-in-depth/SKILL.md)