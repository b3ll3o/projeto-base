/**
 * SEM shebang, de propósito. `check-harness-owner.ts` classifica como harness
 * qualquer arquivo de `.tooling/scripts/ci/` que não comece com `check-`, não
 * termine em `.spec.ts` e tenha shebang — e este módulo não é executado por
 * ninguém: ele é importado pelo `preflight.ts` e pelo `check-teeth-registry.ts`.
 * MEDIDO 2026-10-08: com `#!/usr/bin/env tsx` no topo, `check-harness-owner`
 * acusou este arquivo de HARNESS ÓRFÃO. O guard estava certo — a linha estava
 * errada.
 */
/**
 * A lista de gates do preflight — FONTE ÚNICA, e só dados.
 *
 * Este array vivia dentro de `main()` em `preflight.ts`, não era exportado, e o
 * `check-teeth-registry.ts` reconciliava o registro de dentes contra um LITERAL
 * seu (`PREFLIGHT_GATES`), transcrito à mão. MEDIDO 2026-10-06: inserido um
 * gate fantasma em `preflight.ts`, o preflight imprimiu `✓` e o reconciliador
 * devolveu `EXIT=0` — gate novo rodava sem obrigação nenhuma de entrar no
 * registro, e gate removido de `checks` continuava "registrado".
 *
 * Extrair o array fecha essa direção. A outra fica verificável em vez de
 * herdada: `PREFLIGHT_GATES` abaixo é DERIVADO desta lista, e o
 * `preflight-gates.spec.ts` mede isso mutando a lista — um literal passa em
 * qualquer teste de igualdade e falha nesse.
 *
 * **Por que só dados, e por que este módulo não importa gate nenhum.** O
 * `preflight.ts` e o `check-teeth-registry.ts` precisam da mesma informação, e
 * um módulo que guardasse também a FUNÇÃO criaria um ciclo entre os dois
 * (`preflight-gates` → `check-teeth-registry` → `preflight-gates`). A divisão
 * é: aqui mora QUEM roda e DE ONDE (`id`, `name`, `file`); no `preflight.ts`
 * mora COMO (`RUNNERS`, o mapa `id` → função, com os argumentos de cada
 * chamada). O par é fechado por `idsDeclarados()`, testado no spec.
 */

/** Um gate do preflight: identidade e origem, nunca a função. */
export interface CheckSpec {
  /** Identificador estável da entrada. Chave do mapa `RUNNERS`. */
  id: string;
  /**
   * Nome de exibição, para o olho humano. NÃO é a chave de reconciliação:
   * `tsconfig drift (strict, noUncheckedIndexedAccess)` no painel não casa
   * com `` `check-tsconfig-drift` `` no registro, e casar por semelhança
   * seria a classe 2 do `guard-classes.md`.
   */
  name: string;
  /**
   * Path repo-relative do arquivo que implementa o gate. ESTA é a chave da
   * reconciliação — `check-eslint-drift` entra duas vezes (uma por app) e o
   * que distingue as duas entradas é o par (`name`, `file`), não o `file`
   * sozinho.
   */
  file: string;
}

/** Um gate como o reconciliador o consome. */
export interface GateRef {
  name: string;
  file: string;
}

export const PREFLIGHT_CHECKS: CheckSpec[] = [
  // F2-T2: escopo = todo `.md` versionado (git ls-files), nao só `docs` +
  // `.agents/specs`. Antes, `AGENTS.md` — o indice que todo agent le
  // primeiro para decidir a quem despachar — ficava fora do gate.
  // `docsRoots` é o fallback (walk) caso o git não esteja disponível.
  {
    name: 'Cross-refs em .md versionados',
    file: '.tooling/scripts/ci/check-doc-refs.ts',
    id: 'check-doc-refs',
  },
  {
    name: 'tsconfig drift (strict, noUncheckedIndexedAccess)',
    file: '.tooling/scripts/ci/check-tsconfig-drift.ts',
    id: 'check-tsconfig-drift',
  },
  {
    name: 'ESLint config drift (apps)',
    file: '.tooling/scripts/ci/check-eslint-drift.ts',
    id: 'check-eslint-drift:apps',
  },
  {
    name: 'ESLint config drift (packages)',
    file: '.tooling/scripts/ci/check-eslint-drift.ts',
    id: 'check-eslint-drift:packages',
  },
  {
    name: 'turbo.json drift (pipeline canônico)',
    file: '.tooling/scripts/ci/check-turbo-drift.ts',
    id: 'check-turbo-drift',
  },
  {
    name: 'package.json drift (scripts canônicos + fantasmas)',
    file: '.tooling/scripts/ci/check-package-json-drift.ts',
    id: 'check-package-json-drift',
  },
  {
    name: 'docker drift (.dockerignore + Dockerfile size/base)',
    file: '.tooling/scripts/ci/check-docker-drift.ts',
    id: 'check-docker-drift',
  },
  {
    name: 'review-routing matrix lint (YAML + LOC + reviewer refs)',
    file: 'tooling/scripts/lint-review-routing.ts',
    id: 'lint-review-routing',
  },
  {
    name: 'archive integrity (.agents/runs/archive/*.md frontmatter canônico)',
    file: '.tooling/scripts/ci/check-archive-integrity.ts',
    id: 'check-archive-integrity',
  },
  {
    // Task 1.3 do plano guard-classes. Fecha a divergência que reinava em
    // silêncio: o destino da retrospectiva já foi declarado 10 vezes, em 7
    // arquivos, em 6 notações — uma delas um `test -f` executável com path
    // de máquina, falso em toda máquina.
    name: 'destino da retrospectiva (fonte única, sem 2ª declaração)',
    file: '.tooling/scripts/ci/check-memory-dir-concordance.ts',
    id: 'check-memory-dir-concordance',
  },
  {
    // Fecha o laço DURANTE → DEPOIS. MEDIDO 2026-10-14: o harness já grava
    // memória estruturada durante a tarefa (`originSessionId` em 114 de 117
    // arquivos, MEDIDO 2026-10-15 — o número envelhece a cada memória nova,
    // então quem precisar do valor rode o comando do
    // `check-memory-crystallization.ts`), mas nenhuma delas tem destinação — a
    // regra foi absorvida pela
    // convenção sem que a procedência sobrevivesse. Este gate lê o ledger nas
    // DUAS direções: memória sem linha, e linha sem memória.
    //
    // **Camada 1 local, por construção.** O corpus vive em `$HOME`, que o
    // runner do CI não tem — lá ele reporta `skipped` com motivo, nunca verde.
    // Declarar isso aqui é o que impede a camada 2 de publicar uma regra sobre
    // um controle que não roda nela.
    name: 'Cristalização memória → repo (camada 1 local)',
    file: '.tooling/scripts/ci/check-memory-crystallization.ts',
    id: 'check-memory-crystallization',
  },
  {
    // Issue #47. Fecha a classe 1 que a própria tabela de guard nomeia:
    // `evolucao-agents.md` obriga a atualizar "o agent E sua memória" após
    // mudança de comportamento, e nenhum gate media o par. O caso medido foi
    // o próprio `doc-sync`, que virou report-only com a memória intocada
    // desde 2026-09-22.
    //
    // O gate distingue comportamento de correção de path de propósito: no
    // mesmo commit, `nestjs-specialist` e `stack-code-reviewer` só
    // corrigiram `../../../docs/adr/` → `../../docs/adr/`, delta zero.
    // Acusar os três ensinaria o autor a atualizar memória por ruído.
    name: 'drift agent↔memória (comportamento novo com memória intocada)',
    file: '.tooling/scripts/ci/check-agent-memory-drift.ts',
    id: 'check-agent-memory-drift',
  },
  {
    // Issue #46. `.tooling/` decide se o CI passa, e era a única superfície do
    // repo sem typecheck: `pnpm typecheck` é `turbo run typecheck`, que só
    // alcança workspaces declarados. O gate executa o `tsc` sobre o tsconfig
    // desta própria árvore — que inclui este arquivo.
    name: 'typecheck tooling (.tooling/ + tooling/scripts/)',
    file: '.tooling/scripts/ci/check-tooling-typecheck.ts',
    id: 'check-tooling-typecheck',
  },
  {
    // Task 3.2 do plano guard-classes. Reconcilia o registro de dentes com
    // o preflight E com a matriz de roteamento. Sem ele, o registro
    // envelhece em silêncio e um gate pode morar num diretório que nenhuma
    // `path_glob` alcança — classe 1, condição inalcançável: todo mundo
    // vê verde e nenhuma revisão é despachada.
    name: 'registro de dentes (registro ↔ preflight ↔ roteamento)',
    file: '.tooling/scripts/ci/check-teeth-registry.ts',
    id: 'check-teeth-registry',
  },
  {
    // Task 3.3 do plano guard-classes. Classe 3 — o guard que dispara em
    // si mesmo. Não pergunta se o guard está verde: pergunta se a isenção
    // que o impede de se acusar está pagando pelo trabalho que declara.
    // Um 0 → 0 aqui significa isenção inerte, e a próxima mudança de padrão
    // a transforma num catch que engole o que vier.
    name: 'classe 3 (guard que dispara em si mesmo)',
    file: '.tooling/scripts/ci/check-self-firing-guard.ts',
    id: 'check-self-firing-guard',
  },
  {
    // #117: comando de shell montado por concatenação de valor externo. O
    // vetor é o `execSync` com template literal interpolado — o valor vai
    // CRU para o shell, e um nome de arquivo com `$(comando)` executa o
    // comando no CI.
    //
    // A implementação usa a AST do TypeScript, e não um `grep`: um `grep`
    // casaria os COMENTÁRIOS que citam o defeito (o próprio repositório tem
    // um), e um gate que acusa o próprio comentário do conserto é um gate que
    // alguém desliga.
    //
    // A auditoria do #117 achou DOIS casos reais no repositório — o
    // `check-ignore` (nome de arquivo vindo do PR) e o `gh pr view` do
    // `pr-refresh-gate` (`PR_NUMBER` interpolado) — e o gate achou mais
    // CINCO, todos em codigo de teste e de gate. Os SETE foram corrigidos
    // para `execFileSync` com o argv em array.
    name: 'shell injection (execSync com comando interpolado, #117)',
    file: '.tooling/scripts/ci/check-shell-injection.ts',
    id: 'check-shell-injection',
  },
  {
    // #126: os footers de versão dos SEIS docs canônicos divergirem.
    //
    // A raiz do defeito era a PROCEDÊNCIA, não o footer: o handoff do
    // `release-mode.md` nomeava TRÊS dos arquivos, e o
    // `release-template.yml` — que LÊ os seis e aborta se divergirem —
    // só descobre isso no momento do release.
    //
    // Este gate move a checagem para o PR: a divergência é barrada aqui, e o
    // release nunca chega a abortar. A segunda regra (a versão não pode
    // estar ATRÁS da última tag) pega o outro lado do mesmo defeito — um
    // bump que esqueceu um arquivo. A terceira (o rodapé mudou desde a tag e
    // a versão não) pega o rótulo de versão nomeando DOIS conteúdos.
    name: 'footers de versão divergentes (#126)',
    file: '.tooling/scripts/ci/check-version-footers.ts',
    id: 'check-version-footers',
  },
  {
    // O instrumento que faltava para as skills de auditoria (o F11 da
    // revisão das 23 skills).
    //
    // MEDIDO em 2026-10-29: as 5 skills de auditoria são PROCEDIMENTOS shell
    // determinísticos, e NADA no CI os executava. Três deles estavam
    // quebrados — a regex morta do `release-versioning-audit` (saída vazia),
    // o `tail -1` que lia a versão da tabela de histórico em vez do footer,
    // e o `openapi-audit` que comparava formatos diferentes e gerava 13
    // falsos positivos por auditoria. Nenhum reclamou: skill só quebra
    // quando alguém a executa, e ninguém a executa há semanas.
    //
    // O gate executa os passos declarados `run` de cada skill de auditoria.
    // O bloco bash sem declaração é ERRO — a lista não pode encolher em
    // silêncio (a mesma lição da lista de footers do #126).
    name: 'os passos das skills de auditoria rodam (F11)',
    file: '.tooling/scripts/ci/check-audit-skills.ts',
    id: 'check-audit-skills',
  },
  {
    // Auditoria de seguranca de 2026-11-03: 89 advisories de dependencia
    // (4 criticas, 23 altas) e NENHUM instrumento media. O gate roda o
    // `pnpm audit --json` e reprova quando ha advisory critica ou alta que
    // nao esteja na lista de excecoes versionada.
    //
    // Cada excecao carrega o motivo medido E a verificacao que prova que o
    // motivo continua valendo — a verificacao roda, e se parar de valer a
    // excecao e reprovada. (MEDIDO: o gate pegou a propria excecao do vite
    // mal escrita no primeiro dia.)
    name: 'as advisories de dependencia estao corrigidas ou declaradas',
    file: '.tooling/scripts/ci/check-dependency-audit.ts',
    id: 'check-dependency-audit',
  },
  {
    // Auditoria de seguranca de 2026-11-03: as 21 actions do CI estavam
    // pinadas por TAG — que e' ponteiro mutavel. Quem controla a action move
    // a tag e o codigo novo entra no CI sem revisao nenhuma.
    name: 'as actions do CI estao pinadas por SHA',
    file: '.tooling/scripts/ci/check-ci-action-pinning.ts',
    id: 'check-ci-action-pinning',
  },
  {
    // #139: o HEALTHCHECK de uma imagem precisa de um BINARIO que existe
    // NAQUELA imagem. O `curl` do healthcheck da api estava instalado só no
    // stage `prod` — e o compose de dev troca o `build.target` para `dev`,
    // que não o tem: o probe falhava com "not found", a api nunca ficava
    // `healthy` e o `web` (que depende dela) não subia.
    name: 'o binario do HEALTHCHECK existe na imagem do stage',
    file: '.tooling/scripts/ci/check-docker-healthcheck-binary.ts',
    id: 'check-docker-healthcheck-binary',
  },
  {
    // #134: uma tabela que as MIGRATIONS criam e que o `schema.prisma` não
    // descreve é uma tabela que um `prisma migrate dev` propõe DERRUBAR.
    // MEDIDO: `chaves_de_assinatura` guardava a chave de assinatura do
    // `criar_membership`, e perdê-la quebrava o onboarding inteiro.
    name: 'toda tabela das migrations tem model no schema',
    file: '.tooling/scripts/ci/check-migrations-sem-model.ts',
    id: 'check-migrations-sem-model',
  },
  {
    // #125: o documento OpenAPI versionado divergir do que o código gera.
    //
    // A issue acerta o ponto: sem a spec VERSIONADA, o gate que a compara
    // com a gerada não tem contra o que comparar — e a derivação do `@Api*`
    // decorator fica sendo a única fonte, que é justamente o que se quer
    // perder. A spec saiu do `.gitignore` e passou a ser versionada.
    //
    // ⚠️ O export ESCREVE no arquivo — por isso o gate exporta para um
    // TEMPORÁRIO. Um gate que reescreve a spec versionada antes de compará-la
    // compara o arquivo com ele mesmo, e é "verde" sem medir nada.
    name: 'contrato do OpenAPI (spec versionada = spec gerada, #125)',
    file: '.tooling/scripts/ci/check-openapi-contract.ts',
    id: 'check-openapi-contract',
  },
  {
    // Task 4.1 do plano guard-classes. O `turbo-redirect-differential.sh`
    // era o único instrumento do diretório sem dono. Entrou pelo preflight
    // — e não pelo `ci:local` — porque o CI roda `ci:preflight` e nunca
    // roda `ci:local`.
    //
    // O `file` é o `.sh` de propósito: é o próprio harness que ganha dono,
    // e não um wrapper. Ver a nota em `checkTurboRedirectDifferential`.
    name: 'turbo: differential parser × turbo real',
    file: '.tooling/scripts/ci/turbo-redirect-differential.sh',
    id: 'turbo-redirect-differential',
  },
  {
    // Task 3.4 do plano guard-classes. Controle desligado: (a) todo
    // harness é invocado por algo, (b) todo destino declarado tem guard
    // ligado. Nasceu VERMELHO em 3.4 — nomeando o differential sem dono —
    // e só entra aqui em 4.1, quando esse dono existe. Registrá-lo antes
    // teria tornado todo push impossível por causa de uma dívida conhecida.
    name: 'controle desligado (harness órfão + destino sem guard)',
    file: '.tooling/scripts/ci/check-harness-owner.ts',
    id: 'check-harness-owner',
  },
  {
    // Regra de `git-workflow.md`: demanda implementada com a main
    // desatualizada é rebaseada na main atualizada. Entrei pelo preflight e
    // não pelo `ci:local` pelo mesmo motivo do differential acima — o CI
    // roda `ci:preflight`, e uma regra que só roda na máquina de quem a
    // escreveu não é uma regra do repo.
    //
    // `skipped` quando `origin/main` não existe: aí não há o que medir, e
    // um verde aqui afirmaria que a demanda contém a main atual sem ter
    // perguntado a ninguém.
    name: 'demanda rebaseda na main atual (regra de rebase)',
    file: '.tooling/scripts/ci/check-branch-up-to-date.ts',
    id: 'check-branch-up-to-date',
  },
  {
    // Regra de `e2e-playwright.md`: todo fluxo mapeado tem spec e todo spec
    // pertence a um fluxo mapeado. Entra pelo preflight — e não pelo
    // `ci:local` — pelo mesmo motivo do rebase: o CI roda `ci:preflight`.
    //
    // O que ele mede é PARIDADE DECLARATIVA entre o inventário da convenção e
    // os cabeçalhos `// FLUXO:` dos specs. Que os testes PASSEM é outra
    // camada (`test:e2e` no job `quality`), e confundir as duas é como um
    // gate passa a afirmar verde sobre algo que não mediu.
    name: 'inventário de fluxos ⇄ specs e2e (regra de cobertura e2e)',
    file: '.tooling/scripts/ci/check-e2e-flow-coverage.ts',
    id: 'check-e2e-flow-coverage',
  },
  {
    // A Camada 1 da convenção promete que `ci:local` roda as suítes e2e antes
    // do push, e o script é a única coisa que decide se cumpre. O gate entra
    // pelo preflight, e não pelo `ci:local`, pelo mesmo motivo do gate de e2e:
    // o CI roda `ci:preflight`.
    name: 'ci:local roda as suítes e2e (regra da Camada 1)',
    file: '.tooling/scripts/ci/check-ci-local-e2e.ts',
    id: 'check-ci-local-e2e',
  },
  {
    // Complemento do gate acima, na direção que ele não cobre: `check-ci-local-e2e`
    // afirma que a TASK e2e roda; este afirma que o ESCOPO cobre o workspace.
    // MEDIDO 2026-10-13, `ci:local` filtrava só `@projeto/api` e `@projeto/web`,
    // e `@projeto/shared-types` (que declara `typecheck: tsc --noEmit`) ficava
    // de fora — `turbo ... --dry=json` listava 12 tasks reais sem ele, enquanto
    // `pnpm typecheck` (sem filtro) roda. `check-package-json-drift` não via:
    // ele pergunta se a task pedida tem implementador alcançável, nunca se falta
    // um pacote que devia ter sido pedido.
    name: 'escopo do ci:local cobre o workspace (classe G-009)',
    file: '.tooling/scripts/ci/check-ci-local-scope.ts',
    id: 'check-ci-local-scope',
  },
  {
    // G-H-04 da campanha de auditoria (state-snapshot
    // 20261016T013000Z-auditar-harness-gates-v1-12). Auto-checagem do
    // `PREFLIGHT_CHECKS`: a contagem de `name: '...'` no fonte tem de
    // bater com o tamanho do array exportado. Sem o gate, adicionar
    // uma entrada sem reabrir a exportação silencia o gate (a classe 7
    // de `guard-classes.md`).
    name: 'preflight tem dentes: array vs regex no fonte',
    file: '.tooling/scripts/ci/check-teeth-count.ts',
    id: 'check-teeth-count',
  },
  {
    // G-H-10 da campanha de auditoria. Todo `check-*.ts` em
    // `.tooling/scripts/ci/` deve viver NA RAIZ — não em subdir —
    // porque o preflight descobre por glob plano, e um subdir
    // sombreado passa em silêncio. Mesmo gate cobre o par: a entrada
    // PREFLIGHT_CHECKS aponta para um arquivo que existe.
    name: 'harness em .tooling/scripts/ci/ vive na raiz (sem subdirs)',
    file: '.tooling/scripts/ci/check-harness-location.ts',
    id: 'check-harness-location',
  },
  {
    // MEDIDO 2026-11-03: o merge do #143 deixou marcadores de conflito no
    // `main` publicado (a tabela de histórico de versões), com as duas linhas
    // de versão duplicadas — e a CI ficou VERDE, porque o arquivo resolvido
    // no papel linka, compila e tem o tamanho certo. A classe "conflito que
    // ninguém notou" não tinha instrumento.
    name: 'nenhum marcador de conflito de merge versionado',
    file: '.tooling/scripts/ci/check-merge-markers.ts',
    id: 'check-merge-markers',
  },
  {
    // G-H-03 da campanha. Fecha o gap da auditoria: 26 agents em
    // `.agents/agents/*.md` vs 11 referenciados pela matriz
    // `specialist-routing.md`. Os 15 sem roteamento eram invisíveis:
    // ninguém os disparava, e o gate de skeleton-frontmatter não
    // perguntava se a demanda os alcançava. O gate captura os DOṠ
    // lados: agent órfão (existe sem roteamento) e agent fantasma
    // (citado sem arquivo).
    name: 'agents ↔ matriz de roteamento (sem órfãos, sem fantasmas)',
    file: '.tooling/scripts/ci/check-agent-routing-coverage.ts',
    id: 'check-agent-routing-coverage',
  },
  {
    // O frontmatter do agent CANÔNICO é o que o Claude Code lê: desde que a
    // pasta `.claude/` saiu do repo (ver ADR-0009), o arquivo descoberto É o
    // arquivo canônico — não há wrapper, não há cópia, e a classe de defeito
    // que o `check-binding-canonico` media (a cópia divergindo do canônico)
    // deixou de existir.
    //
    // O que RESTA é o que passa a valer: `name` (casa o arquivo com o
    // subagent), `description` (é o gatilho) e `tools` (sem ele o subagent
    // herda a pool inteira da conversa — o desvio silencioso que o ADR-0008
    // registrava).
    //
    // MEDIDO em 2026-11-09: os 28 agents canônicos declaram os três campos.
    name: 'frontmatter do agent canônico (name/description/tools)',
    file: '.tooling/scripts/ci/check-agent-frontmatter.ts',
    id: 'check-agent-frontmatter',
  },
  {
    // G-H-01 da campanha. Estende `check-package-json-drift` no
    // caminho inverso: o `engines.node` declarado em
    // `apps/*/package.json` (se houver) tem de casar com a faixa da
    // raiz. Sem este gate, um app declarando `engines.node: ">=18"`
    // passava em silêncio — o que torna o `pnpm --config.engine-
    // strict=false` necessário em todos os lugares, e já é o modo de
    // falha medido do PR #82.
    name: 'engines node consistentes (raiz ↔ apps)',
    file: '.tooling/scripts/ci/check-engines-consistency.ts',
    id: 'check-engines-consistency',
  },
  {
    // O runbook envelhece sem aviso: um script sai do `package.json`, uma chave
    // de env some do `.env.example`, e o doc segue mandando o leitor copiar um
    // comando morto. `check-doc-refs` só checa que o arquivo é citado — não que
    // o que ele afirma ainda é verdade.
    name: 'runbook coerente (scripts e env citados ainda existem)',
    file: '.tooling/scripts/ci/check-runbook-drift.ts',
    id: 'check-runbook-drift',
  },
  {
    // Gate prophylático de hardening Docker — issues 83, 84, 88, 89, 90, 91, 92.
    // Documenta o estado-novo (verde) e bloqueia regressões silenciosas
    // (classe 5 de guard-classes.md). Cobre: digest pin em FROM, USER 1001:1001
    // em stage prod, init: true no service api, read_only/cap_drop/security_opt
    // nos 3 services prod, top-level networks: + services NÃO usando default,
    // e .dockerignore excluindo .env.production*.
    name: 'docker hardening (FROM digest + USER + init + cap_drop + networks + .env)',
    file: '.tooling/scripts/ci/check-dockerfile-hardening.ts',
    id: 'check-dockerfile-hardening',
  },
  {
    // Fecha o elo `IR → flow.md` dos diagramas Mermaid de `docs/flows/`. O
    // conversor tinha modo dry-run, mas ele só CONTAVA: editar a IR e não
    // regenerar o `flow.md` saía verde com o markdown válido na frente de
    // todos. MEDIDO 2026-10-16: 15 IRs, 15 casando, e nenhum sinal de que o
    // drift é observável — porque não era.
    //
    // **O que este gate NÃO fecha:** o elo `código → IR`. A IR é autoral e não
    // tem âncora de código (nenhum campo aponta para o fonte), então essa
    // direção é humana e vive no processo documentado em `docs/flows/README.md`.
    name: 'diagramas Mermaid em sincronia com a IR (docs/flows)',
    file: '.tooling/scripts/ci/check-flow-mermaid-sync.ts',
    id: 'check-flow-mermaid-sync',
  },
  {
    // Dá dentes a "todos os testes devem estar passando" (tdd.md). A parte
    // mecânica já existia — `ci:local` encadeia com `&&` e o turbo quebra o
    // build — mas faltava o CONJUNTO: um pacote que declara `test:smoke` que
    // ninguém executa continua "verde" para todo mundo, porque "passando" sem
    // saber quais testes precisam passar é critério inerte sobre conjunto
    // vazio. A exceção é DECLARADA na tabela de tdd.md, nunca inferida.
    name: 'conjunto de testes: todo test* roda no ci:local ou é exceção declarada',
    file: '.tooling/scripts/ci/check-test-set-covered.ts',
    id: 'check-test-set-covered',
  },
  {
    // PR #101 (2026-10-17): o `X-Tenant-Id` virou conferido no `JwtAuthGuard`,
    // mas `escopoDoTenant` é uma TRADUÇÃO — nada impede o próximo repositório
    // de abrir o escopo de um `@Param`. Todo predicado de RLS compara a coluna
    // ALVO contra `escopo_atual()` e nenhuma função do banco pergunta pelo
    // REQUERENTE: quem escreve o GUC decide de que empresa fala.
    //
    // **O que este gate NÃO fecha:** a rota chegando ao escopo de outro arquivo
    // (controller → repositório), que exigiria grafo de chamadas. O resíduo sai
    // em `advisories` como NÚMERO — silêncio seria vender cobertura que a
    // varredura não fez.
    name: 'escopo de tenancy não vem da rota (defeito + resíduo medido)',
    file: '.tooling/scripts/ci/check-tenant-scope-source.ts',
    id: 'check-tenant-scope-source',
  },
  {
    // MEDIDO 2026-10-19: a `descricao` de cada flag vivia em DUAS cópias sem
    // derivação — a string do catálogo e o exemplo JSON do contrato HTTP, duas
    // vezes. Trocar o texto do catálogo deixou o contrato mentindo, e o
    // contrato abre dizendo que a spec ganha em caso de divergência (verdade
    // para status, falsa para o texto que o admin lê antes de desligar).
    //
    // As DUAS direções são o gate: catálogo→contrato pega descrição
    // desatualizada; contrato→catálogo pega o exemplo que sobreviveu à chave
    // que saiu — o modo de falha silencioso, porque o documento continua bem
    // formado.
    name: 'contrato HTTP das feature flags bate com o catálogo (nos 2 sentidos)',
    file: '.tooling/scripts/ci/check-feature-flag-contract.ts',
    id: 'check-feature-flag-contract',
  },
  {
    // pt-BR (2026-10-22): a regra DRY tem DOIS gates, porque tem duas metades
    // medíveis — o CONHECIMENTO (o termo, que tem um dono) e a LÓGICA (o bloco
    // repetido). MEDIDO: o repo já é DRY na lógica (zero blocos de 16+ linhas
    // repetidos em produção) e a repetição que sobra é de termo.
    name: 'termo de domínio tem UM dono (regra DRY, parte 1)',
    file: '.tooling/scripts/ci/check-repeticao.ts',
    id: 'check-repeticao',
  },
  {
    name: 'lógica não repete bloco (regra DRY, parte 2)',
    file: '.tooling/scripts/ci/check-bloco-duplicado.ts',
    id: 'check-bloco-duplicado',
  },
  {
    // pt-BR (#110, 2026-10-19): as PORTAS declaradas no contrato existem no
    // código, e todo controller que tranca uma chave está na lista. Sem este
    // gate, uma quarta porta de `tenancy.invites` nascia ABERTA com o preflight
    // verde — `check-feature-flag-contract` compara catálogo ↔ contrato e não
    // olha código nenhum.
    //
    // ⚠️ Gate novo fora do preflight não é gate fraco — é pior que ausência
    // (fluxo §7.3), porque consome confiança. Por isso está aqui, e não num
    // script solto.
    name: 'as portas declaradas de cada flag existem no código (nos 2 sentidos)',
    file: '.tooling/scripts/ci/check-feature-flag-portas.ts',
    id: 'check-feature-flag-portas',
  },
  {
    // pt-BR (2026-10-29): a convenção `documentacao.md` diz que a documentação
    // é parte do código, e nada media isso. MEDIDO: `apps/api/src/modules/` tem
    // 6 bounded contexts e `docs/api/` tinha 2 — `feature-flags`, `health`,
    // `profiles` e `tenancy` não tinham NENHUMA referência, e o preflight
    // ficava verde. O `doc-sync` não cobre: o mapeamento dele é uma lista de
    // 5 caminhos hardcoded, e um módulo novo não gera ação nem alerta.
    //
    // O gate mede COBERTURA (existe doc canônico para cada unidade da
    // matriz da convenção). NÃO mede frescor — o doc existir não quer dizer
    // que ele ainda diz a verdade — e isso é declarado no cabeçalho dele.
    name: 'cobertura de documentação (unidade de código → doc canônico)',
    file: '.tooling/scripts/ci/check-doc-coverage.ts',
    id: 'check-doc-coverage',
  },
  {
    // pt-BR (2026-10-29): o `check-doc-coverage` mede COBERTURA (o doc
    // EXISTE?). A regra mais forte do PR — "doc que mente é P0" — seguia sem
    // instrumento. MEDIDO 2026-10-29: **5 claims numéricas do repo já
    // mentem** (todas de "o doc afirma um número que o código não produz
    // mais"), e nenhuma delas é de "o doc não existe".
    //
    // O gate confere o par comando → valor que o doc CITA: o comando tem
    // que estar lá, e o valor ao lado dele tem que bater com a derivação
    // (o código real). A derivação é TypeScript — o gate NÃO executa shell,
    // porque o registry é versionado e um PR pode editá-lo (ele declara **o
    // que** medir, não **quanto**).
    name: 'claims numéricos dos docs (doc afirma o que o código produz)',
    file: '.tooling/scripts/ci/check-doc-claims.ts',
    id: 'check-doc-claims',
  },
  {
    // pt-BR (2026-11-18): o kit completo de documentação moderna (5 pilares,
    // 14 itens) entrou no repo como OBRIGATÓRIO — e "obrigatório" sem
    // instrumento é prosa. A convenção `kit-documentacao.md` declara a matriz
    // (item → doc canônico → specialist → auditor → âncoras), e este gate a lê
    // **por nome de coluna** e mede cada linha: o doc existe, tem as âncoras,
    // o índice cita, os dois donos existem, e os itens condicionais estão
    // declarados (a não-aplicabilidade do AsyncAPI é declarada, e o gatilho
    // que a invalida é medido).
    //
    // O gate NÃO tem a lista dos 14 itens no código: a matriz é a fonte
    // única, como no `check-doc-coverage` (que lê a tabela de exceções da
    // `documentacao.md`).
    name: 'cobertura do kit de documentação (14 itens, 5 pilares)',
    file: '.tooling/scripts/ci/check-doc-kit.ts',
    id: 'check-doc-kit',
  },
  {
    // pt-BR (2026-10-29): o teto de 300 linhas para `.md` é a regra mais
    // antiga do repo e a única que NENHUM gate mediava. MEDIDO: `grep -rln
    // 'MAX_LOC' tooling/scripts/ .tooling/scripts/ | grep -v spec` devolve UM
    // arquivo, e ele mede UMA matriz só. Um agente podia escrever um `.md` de
    // 3.000 linhas que ninguém veria.
    //
    // O teto NÃO vale para tudo, e a lista do que está fora é a fonte única
    // (exportada do gate): registro datado (`docs/superpowers/**`), artefato
    // de execução (`.agents/runs/**`) e vendor (`.agents/skills/graphify/**`).
    name: 'teto de linhas da documentação viva (≤ 300)',
    file: '.tooling/scripts/ci/check-doc-size.ts',
    id: 'check-doc-size',
  },
  {
    // pt-BR (2026-10-29): MEDIDO, `tsconfig.base.json` declarava `@projeto/ui`
    // → `./packages/ui/src`, que não existe (o `packages/` tem
    // `eslint-config`, `shared-types` e `tsconfig`). Nenhum import usava o
    // alias — só a própria declaração. O `check-tsconfig-drift` não pega:
    // ele compara `strict` e `noUncheckedIndexedAccess`, e `paths` não está
    // entre elas.
    //
    // pt-BR (2026-11-27): o alvo de um `paths` do TS é um LOCAL DE MÓDULO, e
    // o TS aceita arquivo, diretório e padrão com `*` — e com vários
    // destinos basta um existir (ele os tenta em ordem). A regra antiga
    // ("aponta para um diretório que existe") acusava formas legítimas: o
    // `"@/*"` do `apps/web` (150 imports `@/…`) virava "alias morto", e o
    // gate media só o `tsconfig.base.json`. Agora o gate mede TODOS os
    // tsconfigs e julga o alvo na forma que o TS aceita.
    //
    // MEDIDO em 2026-11-27: o `paths` NÃO é mesclado no `extends` (o filho
    // SUBSTITUI o do pai), então o gate julga cada DECLARAÇÃO por si — pai
    // vivo + filho que substitui por um quebrado é VERMELHO.
    name: 'alias de path aponta para um local que existe (como o TS aceita)',
    file: '.tooling/scripts/ci/check-path-alias.ts',
    id: 'check-path-alias',
  },
  {
    // pt-BR (2026-11-09): a camada de SKILLS não tinha instrumento nenhum.
    // O `check-doc-coverage` mede BC → doc, rota → doc e package → doc; o
    // `check-agent-routing-coverage` mede o lado dos **agents** (órfão e
    // fantasma). O lado das **skills** — indexada, alcançável, com dono
    // recíproco, descobrível — não tinha gate.
    //
    // MEDIDO 2026-11-09: o `README.md` contava 29 skills e as 29 existiam,
    // e `grep -c ddd-hexagonal-validation AGENTS.md` = 0 — a skill é citada
    // por 3 agents e **não está indexada**. Contagem não é cobertura.
    //
    // As 5 regras: INDEXADA (citada no `AGENTS.md`, o índice canônico),
    // SEM DONO (nenhum agent, workflow ou skill a cita), RECÍPROCA (a skill
    // declara "Quem invoca: X" e X não a cita de volta), DESCOBRÍVEL (o
    // frontmatter que o harness lê tem `name` e `description`, e o `name` é
    // o nome do diretório) e FANTASMA (o índice aponta para uma skill que
    // não existe).
    name: 'cobertura da camada de skills (indexada, alcançável, descobrível)',
    file: '.tooling/scripts/ci/check-skill-coverage.ts',
    id: 'check-skill-coverage',
  },
  {
    // O MESMO pacote declarado em VERSÕES diferentes em workspaces diferentes.
    // MEDIDO 2026-11-09: 4 pacotes divergiam (@types/node, tsx, typescript,
    // vitest) e o check-package-json-drift (que confere os SCRIPTs) não via
    // nada. Duas versões no lockfile = duas cópias em node_modules.
    name: 'versão única por pacote entre os workspaces (sem drift de dependência)',
    file: '.tooling/scripts/ci/check-dependency-drift.ts',
    id: 'check-dependency-drift',
  },
  {
    // A IDADE da dependência, que o check-dependency-audit (advisory) não
    // mede. O .github/dependabot.yml afirma que o pnpm tem dono próprio
    // (renovate) — MEDIDO 2026-11-09: não existe renovate no repo. A major
    // pendente tem que estar declarada, com motivo, e não pode envelhecer.
    name: 'frescor das dependências (a major pendente tem dono e motivo)',
    file: '.tooling/scripts/ci/check-dependency-freshness.ts',
    id: 'check-dependency-freshness',
  },
  {
    // O COMENTÁRIO de versão da action — o que o HumansONS do GitHub mostra ao
    // aprovador. O check-ci-action-pinning confere só o formato do SHA.
    // MEDIDO 2026-11-09: o PR #154 do Dependabot subia pnpm/action-setup
    // para 6.1.1 e deixava o comentário '# v3'.
    name: 'comentário de versão das actions (o pin e o que o humano lê)',
    file: '.tooling/scripts/ci/check-action-version-comment.ts',
    id: 'check-action-version-comment',
  },
  {
    // Todo job que roda a suíte de testes do tooling tem que GERAR o client
    // do Prisma antes. MEDIDO 2026-11-09 (PR #156): o job `preflight` roda
    // `pnpm tooling:test` sem `db:generate`, e o spec
    // `ambiente-local.spec.ts > o client do repo REAL` mede o client de
    // verdade. O job só passava porque o `cache: pnpm` é chaveado pelo
    // lockfile e o store restaurado já trazia o client — com store limpo
    // (o que acontece na PR que muda a dependência) o job falha.
    name: 'o CI gera o client do Prisma antes de medir o client do Prisma',
    file: '.tooling/scripts/ci/check-ci-prisma-client-ready.ts',
    id: 'check-ci-prisma-client-ready',
  },
  {
    // A pasta única (2026-11-09): este repo tem UMA pasta de tooling de IA —
    // `.agents/`. Até aqui existiam DUAS (`.agents/` e `.claude/`), e a
    // segunda era uma cópia: 30 wrappers que repetiam o `name`/`description`
    // que o `SKILL.md` canônico já tinha. MEDIDO 2026-11-09: o Claude Code
    // 2.1.319 descobre skill de projeto **só** em `.claude/skills/` — uma
    // pasta com apenas `.agents/skills/probe-skill/` devolveu ZERO skill de
    // projeto — mas a mesma pasta com `.claude` como symlink para `.agents`
    // devolveu 30 skills e 28 agents, **sem wrapper nenhum**.
    //
    // A pasta `.claude/` foi para fora do repo: o binding do Claude Code é
    // feito na máquina (`~/.claude/`), e o que ele aponta é `.agents/`.
    // Este gate fecha a regra de `AGENTS.md` §1.3 — e sem ele a regra
    // seria prosa: o `.gitignore` esconderia a pasta do `git status`, e
    // ninguém veria ela voltar.
    name: 'pasta única de tooling de IA (só `.agents/`)',
    file: '.tooling/scripts/ci/check-pasta-unica.ts',
    id: 'check-pasta-unica',
  },
  {
    // A regra de revisão de PR precisa de DOIS instrumentos, e este é o
    // segundo: o gate que mede a regra (`tooling/scripts/pr-review-gate.ts`,
    // no CI) e o gate que mede se o PROCESSO continua ligado.
    //
    // Sem este, a regra envelhece em prosa: o workflow `pr-review.yml` sai do
    // repo, o script `pr:review-check` sai do `package.json`, a convenção sai
    // do índice — e o `review-comment` continua publicando um status que
    // ninguém exige. É a classe 1 do `guard-classes.md` ("condição
    // inalcançável"), o mesmo modo de falha que o repo já mediu no
    // `review-router` (9 reviewers despachados para um `console.log`).
    name: 'processo de revisão de PR ligado (workflow, gate, convenção, índices)',
    file: '.tooling/scripts/ci/check-pr-review-wired.ts',
    id: 'check-pr-review-wired',
  },
  {
    // O `ssh` do `deploy.yml` rodava sem destino: cinco linhas de comentário
    // no meio de um comando com continuação por `\` — o shell remove
    // `\`+newline antes de tokenizar, e o `#` engole o resto do comando.
    // `bash -n` devolve `rc=0`; o CI do PR fica verde e o deploy quebra no
    // merge em `main`. Este gate é o instrumento da classe.
    name: 'comentário dentro de continuação por `\\` em bloco `run:` de workflow',
    file: '.tooling/scripts/ci/check-workflow-run-continuation.ts',
    id: 'check-workflow-run-continuation',
  },
  {
    // A IDENTIDADE VISUAL do email é a do app — e o email não roda
    // Tailwind (o cliente de email não lê `@theme` nem folha de estilo
    // externa), então o valor inline é uma transcrição manual. Transcrição
    // manual diverge em silêncio: alguém muda o azul do app, o email sai
    // com a cor velha, e o defeito só aparece em produção.
    //
    // Este gate compara a CÓPIA (`apps/api/src/modules/mail/infrastructure/
    // design/tokens.ts`) com o `@theme` de `apps/web/app/globals.css` e
    // acusa a divergência pelo nome do token, com os DOIS valores.
    name: 'os tokens do email batem com o @theme do app',
    file: '.tooling/scripts/ci/check-estilizacao-email.ts',
    id: 'check-estilizacao-email',
  },
  {
    // A regra event-driven (convenção `event-driven.md`): nome canônico do
    // evento, quem emite, quem consome, efeito colateral escrito direto e
    // segredo no payload.
    name: 'arquitetura event-driven (nome, emissão, consumo, efeito colateral)',
    file: '.tooling/scripts/ci/check-event-driven.ts',
    id: 'check-event-driven',
  },
  {
    // O runner do GitHub puxa imagem do Docker Hub anonimamente e o limite de
    // pull estoura (MEDIDO 2026-12-16 no PR #233: `toomanyrequests` em
    // `postgres:16-alpine` e `moby/buildkit:buildx-stable-1`, 3 runs seguidas).
    // O CI puxa por `mirror.gcr.io`; sem este gate, o próximo job novo que
    // usar Testcontainers ou buildx volta a puxar do Hub e o CI vermelho
    // reaparece sem nada errado no PR.
    name: 'o CI puxa imagem por mirror.gcr.io (buildx e Testcontainers)',
    file: '.tooling/scripts/ci/check-ci-registry-mirror.ts',
    id: 'check-ci-registry-mirror',
  },
];

/**
 * A mesma lista, na forma que o reconciliador consome — derivada, nunca escrita
 * à mão: um literal aqui reabriria exatamente o furo que este módulo existe
 * para fechar.
 *
 * **Função, e não constante, e isso não é estilo.** MEDIDO 2026-10-08:
 * exportar `const PREFLIGHT_GATES = PREFLIGHT_CHECKS.map(...)` faz o
 * `preflight-gates.spec.ts` ficar VERMELHO com "expected 17 to be 18" — o
 * derivado foi avaliado uma vez, no carregamento do módulo, e a lista mudou
 * depois. O teste existe para mutar a lista; com constante ele mede um retrato.
 * Isso é a mesma armadilha do factory de `vi.mock` avaliado uma vez por
 * arquivo: o cache é a coisa, e ele é invisível.
 */
export function preflightGates(): GateRef[] {
  return PREFLIGHT_CHECKS.map(({ name, file }) => ({ name, file }));
}

/**
 * Os `id` declarados, para o `preflight.ts` fechar o par com `RUNNERS`.
 *
 * Função, e não constante exportada, pelo mesmo motivo de `preflightGates()`:
 * um array derivado que qualquer importador pode mutar é um array que alguém
 * muta.
 */
export function idsDeclarados(): string[] {
  return PREFLIGHT_CHECKS.map((c) => c.id);
}
