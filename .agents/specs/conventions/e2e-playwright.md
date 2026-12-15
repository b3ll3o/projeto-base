---
name: e2e-playwright
version: 1.11
updated: 2026-12-01
maintainer: test-writer
description: "Convenção canônica de cobertura e2e de frontend — todo fluxo de usuário COM tela é mapeado no inventário abaixo e coberto por um spec Playwright que atravessa browser, Next, Server Action, API HTTP e Postgres de ponta a ponta. Gate automatizado em check-e2e-flow-coverage.ts; execução no CI."
---

# Convenção: `e2e-playwright` (cobertura e2e de frontend)

> pt-BR: define a obrigatoriedade de que **todo fluxo de usuário com tela**
> esteja mapeado e coberto por um spec Playwright que atravessa o backend.
> Sub-spec referenciada por [AGENTS.md §6](../../../AGENTS.md).

## Objetivo

Fechar a lacuna que nenhuma das outras camadas cobre.

Antes desta convenção o repo tinha três camadas de teste, e a mais importante
não existia:

- **unit (Vitest, jsdom)** — o `CadastroUsuarioForm` recebe a Action por
  **prop**, com a real como padrão. Nos testes ela é quase sempre uma
  simulação: **o componente nunca fala com a API**.
- **integration + e2e (Vitest + `app.inject`)** — só em `apps/api`. Bate nos
  8 endpoints por HTTP, mas **nunca renderiza uma tela**.
- **e2e de browser** — inexistente.

O resultado é uma classe inteira de defeito invisível: o `POST /users`
responde 201, a Action mapeia o erro certo, a página tem o `force-dynamic`
certo — e ainda assim o cadastro não aparece, porque o único momento em que
browser, Next, Server Action, HTTP e Postgres participam do **mesmo** evento é
quando alguém abre a página.

## Escopo

Vale para **todo fluxo de usuário que tenha tela**.

**Não** vale para endpoint sem tela. Hoje são 6: update, delete, restore,
history, get-by-id e `/api/health`. Esses continuam cobertos pelo e2e de API
(`apps/api`, projeto `e2e` do Vitest, via `app.inject`), que é a camada certa
para eles — um `app.inject` não renderiza nada, e um browser para testar um
endpoint que ninguém vê seria custo sem cobertura.

## A Regra

> **Toda tela da aplicação precisa de um fluxo mapeado e de um spec e2e que a
> atravesse.** Tela nova sem linha no inventário é vermelho no preflight, com o
> path nomeado.

A regra tem duas metades, e a segunda é a que costuma faltar:

1. **Todo fluxo tem spec, todo spec pertence a um fluxo.** Isso é paridade
   entre o inventário e os cabeçalhos `// FLUXO:` dos specs — dois conjuntos
   escritos à mão.
2. **Toda rota da aplicação está no inventário.** O inventário transcreve a
   coluna `Rota`, e o gate confere cada token dela contra os `page.tsx` de
   `apps/web/app/**`, que ninguém escreve.

Sem a segunda metade, a regra é circular: o inventário pode ficar em paridade
consigo mesmo enquanto uma tela inteira passa sem cobertura. Foi exatamente o
que aconteceu com `/me/profile` até 2026-10-16 — o preflight anunciava
"reconciliado sobre 12 fluxo(s) e 12 spec(s)" com a tela fora, porque reconciliar
dois conjuntos escritos à mão não é medir a aplicação.

### Se uma tela não pode (ou não deve) ter spec

Não se inventa uma linha vazia. A linha do inventário **precisa dizer por
que** — e o nome da rota na coluna `Rota` continua obrigatório, porque é ele
que faz a tela aparecer no gate. Uma rota isenta é uma decisão registrada, não
um silêncio.

## Inventário de Fluxos

> ⚠️ **Esta tabela é dado, não prosa.** O gate
> `.tooling/scripts/ci/check-e2e-flow-coverage.ts` lê estas linhas e as
> compara com os specs de `apps/web/e2e/*.spec.ts`. Editar o inventário sem
> criar o spec (ou o contrário) deixa o preflight vermelho, nomeando o fluxo.

| Fluxo | Rota | Nome | Spec | Estados cobertos |
|-------|------|------|------|-------------------|
| F1 | `/users` | Listagem de usuários | `f1-listagem.spec.ts` | com dados · vazio · API fora do ar |
| F2 | `/users/novo` → `/login?cadastrado=1` → `/users` | Cadastro com sucesso | `f2-cadastro-sucesso.spec.ts` | cria · redireciona · confirmação no login · aparece na lista · normalização |
| F3 | `/users/novo` | Validação no cliente | `f3-cadastro-validacao.spec.ts` | vazio · email malformado · limite de tamanho · foco no 1º inválido |
| F4 | `/users/novo` | Email duplicado | `f4-cadastro-email-duplicado.spec.ts` | 409 → erro no campo · valores preservados · `aria-invalid` |
| F5 | `/users/novo` | Erro genérico | `f5-cadastro-erro-generico.spec.ts` | 500 com traceId · rede caída sem traceId |
| F6 | `/` ↔ `/users` ↔ `/users/novo` | Navegação | `f6-navegacao.spec.ts` | home · link da listagem · Cancelar · reflow a 320px · anel de foco no instante |
| F7 | `/login` → `/users` | Login de usuário | `f7-login.spec.ts` | válido · senha errada · e-mail inexistente · `autocomplete` · saída para o cadastro |
| F8 | `/users` ↔ `/login`, `/users/novo` | Rota protegida sem sessão | `f8-sessao-obrigatoria.spec.ts` | sem cookie vai ao login · **sem cookie o cadastro é alcançável** · conteúdo NÃO entregue · cookie inválido · volta pelo login |
| F9 | `/admin/profiles` | Listagem de perfis (admin) | `f9-admin-profiles.spec.ts` | admin vê os perfis como CARDS clicáveis · o card do perfil leva às PESSOAS que o têm · o card da pessoa leva à FICHA dela · o clique numa pessoa do FIM da lista ROLA a ficha para a viewport (o `#ficha` do link) · o admin da EMPRESA vê as pessoas pelo VÍNCULO da membership (o `users.profile_id` é nulo para conta de produto) · quase-admin vê "Acesso restrito" · nenhum card renderiza |
| F10 | `/admin/profiles/new` → `/admin/profiles/[slug]` | Criação de perfil | `f10-admin-novo-perfil.spec.ts` | cria com permissão inicial · redireciona ao detalhe · `isAdmin` não é oferecido · quase-admin recusa |
| F11 | `/admin/profiles/[slug]` | Detalhe e troca de permissões | `f11-admin-perfil-detalhe.spec.ts` | perfil comum: marca e salva · perfil de sistema: somente leitura, sem form · quase-admin recusa e não vê o slug |
| F12 | `/admin/users` | Atribuição de perfil a usuário | `f12-admin-usuarios.spec.ts` | atribui e o card reflete · na empresa o membro entra com `funcionario` e não há "sem perfil" · quase-admin recusa e não vê nome/e-mail |
| F13 | `/me/profile` | Meu perfil | `f13-meu-perfil.spec.ts` | admin vê o bypass · perfil comum vê nome, slug e permissões · sem perfil: deny-by-default · sem sessão vai ao login |
| F14 | `/admin/flags` | Ativação e desativação de funcionalidades (admin) | `f14-admin-flags.spec.ts` | admin desliga e religa e a tela reflete · a flag salva NA TELA é a que a rota respeita (404 desligada · 403 ligada) · quase-admin recusa e o menu não oferece o link |
| F15 | `/admin/profiles/[slug]` | Edição dos metadados do perfil | `f15-admin-editar-perfil.spec.ts` | admin renomeia e descreve e **o banco é lido** (o `value` do input não prova gravação) · perfil `isAdmin`: somente leitura, sem formulário |
| F16 | `/empresa/nova` → `/users` ↔ `/convite/[token]` → `/users/novo` → `/login` → `/users` | Onboarding de empresa | `f16-onboarding-empresa.spec.ts` | conta própria sem empresa é levada a criar uma · a empresa criada dá à pessoa o perfil de DONO · quem entra por convite entra NA empresa que convidou · o admin de SISTEMA não é levado a criar empresa |
| F17 | `/admin/tenancy` | Inventário de empresas e usuários (admin) | `f17-admin-tenancy.spec.ts` | admin vê a empresa, o slug e o membro · admin vê o usuário e a empresa a que ele pertence · quase-admin recusa e não vê nome/e-mail |
| F18 | `/login` | Cabeçalhos de segurança: CSP com nonce por requisição (o nonce do header é o dos scripts), `nosniff`, `X-Frame-Options`, HSTS, sem `X-Powered-By`, e o `Referrer-Policy` da rota do token | `f18-cabecalhos-de-seguranca.spec.ts` |
| F19 | `/users` → `/login` | Sair revoga o refresh token | `f19-sair.spec.ts` | CONTROLE: com a sessão viva, o refresh renova · depois do "Sair", o mesmo token é recusado (401 `INVALID_TOKEN`) |
| F20 | `/users` → `/users/[id]` → `/empresa/[id]` | Detalhe do usuário e as empresas em que ele está (admin do sistema e dono da empresa) | `f20-admin-usuario-detalhe.spec.ts` | admin abre a pessoa da listagem · os cards mostram as empresas em que ela está · o card abre a empresa e os membros · id inexistente é 404 · a 320px as duas telas não rolam na horizontal · o DONO abre um colega e vê SÓ a empresa do escopo dele (a de fora não aparece) e o card não é link · quem não administra em nenhum escopo não abre o detalhe |
| F21 | `/users/[id]` | Histórico de auditoria de uma pessoa (admin do sistema) | `f21-historico-usuario.spec.ts` | admin vê as DUAS versões da pessoa — a criação com o nome ANTIGO e a alteração com o novo · a versão, o que houve, o nome e o e-mail de CADA versão, o quando, quem mudou (pelo nome ATUAL do ator) · **o motivo NÃO vira coluna** — o `reason` é `null` em quase toda linha (medido), e o que existe (a restauração) aparece na LINHA do evento · a versão mais RECENTE vem primeiro, e a paginação leva às mais antigas (com o volta para as mais recentes) · o DONO abre o detalhe mas o histórico não é entregue (a trilha é do admin do SISTEMA) |

⚠️ **15 rotas, 21 fluxos.** MEDIDO 2026-11-17 — `find apps/web/app -name 'page.tsx' | wc -l` → `15` e `grep -c '^| F[0-9]' .agents/specs/conventions/e2e-playwright.md` → `21` (com o route handler, `find apps/web/app -name 'page.tsx' -o -name 'route.ts' | wc -l` → `16`).

⚠️ **O roteiro de F2–F15 está na §Revisões, uma linha por versão.** F2–F5 são
quatro estados **da mesma** rota e F6 atravessa três; F9–F12 são as quatro telas
`/admin/*` do RBAC (#97), e cada uma tem um teste que é o **negativo** do
acesso — sem eles, "admin vê a tela" e "qualquer um vê a tela" passam no mesmo
spec.

F16 é o funil de onboarding de empresa, e ele é o primeiro fluxo que afirma
**para ONDE** o login leva. Antes o destino era fixo (`/users`); agora ele
depende de a conta pertencer a alguma empresa — e o par de testes que segura
isso é o **mesmo código com decisões opostas**: a conta própria sem empresa vai
criar uma, e o administrador de SISTEMA (que não pertence a empresa nenhuma
por definição) NÃO vai. Um funil que mandasse todo mundo para `/empresa/nova`
passaria no primeiro e falharia no segundo; um funil que mandasse ninguém
passaria no segundo e falharia no primeiro. O F16 mede também o perfil EFETIVO
(`dono`) pela permissão que só ele tem entre os três da empresa
(`admin.manage-profiles`) — o rótulo do perfil na tela não separaria `dono` de
`gestor`. MEDIDO 2026-10-21: a e2e F8 mudou de expectativa junto com o
produto — a conta sem empresa passou a ser levada a `/empresa/nova`, e o F7
ganhou uma empresa para continuar medindo o que sempre mediu (o login).

F17 é o INVENTÁRIO de tenancy do administrador de SISTEMA — a tela que mostra
as empresas com os seus membros e os usuários com as suas empresas, nas duas
direções. O que o spec segura é o NEGATIVO: o quase-admin (que tem as três
chaves `admin.manage-*` no banco) vê "Acesso restrito" e não vê o nome nem o
e-mail de ninguém. Sem ele, "admin vê a tela" e "qualquer um vê a tela"
passariam no mesmo arquivo — e a escalada que a permissão não segura (o
`gerente` de empresa recebe `listAllPermissions()`) é exatamente o que esta
tela não pode abrir.

F19 é o "Sair": a sessão é apagada e o refresh token do cookie é REVOGADO na
API, com um CONTROLE que prova que ele renovava antes.

F20 é o inventário de tenancy do administrador de SISTEMA na direção de UMA
pessoa: a listagem `/users` vira clicável, o detalhe mostra as empresas em que
ela está inserida — em cards clicáveis, cada um abrindo a empresa e os seus
membros. O spec segura o PAR RECUSA/LIBERDADE: o clique só existe para o
administrador de SISTEMA, e o que o separa dos demais é o `isAdmin` GLOBAL
(NÃO o recorte da listagem: sem `tenant_id`, `GET /users` responde no bucket
GLOBAL e mostra a base inteira). E a recusa é medida COM o dado plantado: "não
vê o nome" passa no vazio. ⚠️ O ator negativo é o DONO da empresa, com a
empresa no cookie — o caso exato que a tela precisa recusar. A ESCOLHA do
guard é do spec UNIT: as duas recusas caem na mesma tela e o e2e não as
distingue.

⚠️ **Desde 2026-10-13 quase todo spec roda autenticado, e isso é invisível na
tabela.** `/users` — a LISTAGEM — chama `exigirSessao()` (redireciona para
`/login`); a sessão é plantada por cookie (`comSessao`, em
`support/fixtures.ts`), e não pelo login pela tela — que **é** o F7, e
transformá-lo em pré-requisito faria uma falha no formulário derrubar a
listagem e a navegação. Um spec que mede o estado deslogado chama `clearCookies(page)` no próprio corpo.

⚠️ **`/users/novo` NÃO está protegida, e a coluna de rota diz isso.** `POST /users`
é público na API (decisão D-2), então exigir sessão na tela de cadastro não
impedia ninguém de criar conta — só impedia a pessoa, num beco sem saída: o link
"Criar conta" do login aponta para lá e quem não tinha conta voltava para o
login. O F8 afirma as duas metades (`/users` leva ao login, `/users/novo` é
alcançável) porque o par é o que segura a decisão; uma metade sozinha passaria
com o produto inteiro do avesso.

Cada spec declara o id do fluxo na **primeira linha**:

```ts
// FLUXO: F3 — Validação no cliente
```

É esse cabeçalho que liga o spec ao inventário. Um spec sem `FLUXO:` é
erro — "o nome do arquivo já diz" não é rastreabilidade, é coincidência.

## Como Adicionar um Fluxo

Fluxo novo é **duas entradas no mesmo PR**, e o gate transforma o meio-cumprido
em vermelho:

1. Uma linha na tabela de **Inventário de Fluxos** acima.
2. Um `apps/web/e2e/f<N>-<slug>.spec.ts` começando com `// FLUXO: F<N>`.

E a coluna `Rota` da linha nova não é decoração: ela é conferida contra os
`page.tsx` do disco. Tela nova sem linha é o que o gate accuse — e a ordem
importa, porque o gate roda no preflight e a linha sai antes do spec quebrar o
build.

Comandos:

```bash
# A suíte (sobe Postgres efêmero + API + Next e roda os specs)
pnpm --filter @projeto/web test:e2e

# Só um arquivo
pnpm --filter @projeto/web test:e2e f3-cadastro-validacao.spec.ts

# O gate de paridade (rápido, não sobe nada)
pnpm ci:preflight
```

## O que a Suíte Monta

`e2e/global-setup.ts` sobe quatro coisas, nesta ordem — a ordem é load-bearing:

1. **Postgres efêmero** (Testcontainers). **Não** é o banco de dev, que tem
   dados reais.
2. **API Nest** — o `src/main.ts` de verdade, numa porta livre. Não
   `app.init()`: `init()` não binda porta, e um browser não faz `inject`.
3. **`next build`** em `.next-e2e/` — não `next dev`, que traz overlay,
   avisos de StrictMode e effects duplicados, exatamente onde esta suíte
   afirma (`startTransition`, `pendente`).
4. **`node .next-e2e/standalone/server.js`** — e **não** `next start`, que o
   Next 15.5 desaconseha sob `output: 'standalone'`.

Ver [`apps/web/playwright.config.ts`](../../../apps/web/playwright.config.ts)
para `workers: 1` (justificativa do isolamento por banco) e para o porquê de
não haver `baseURL`.

⚠️ **`workers: 1` é uma dependência com teeth, não um comentário.**MEDIDO
2026-10-08: `grep -rn "workers"` sobre `.tooling/scripts`, `tooling/scripts`,
`apps/web` e `.agents/specs` trazia 6 ocorrências e ZERO travas — só a config,
comentários e esta linha. A dependência existia sem amarra desde que
`e2e/support/banco.ts` passou a fazer `docker stop` no container COMPARTILHADO:
com 2 workers o F5 derruba o Postgres enquanto o outro está no meio de um
spec. O guard é
[`apps/web/playwright-isolamento.spec.ts`](../../../apps/web/playwright-isolamento.spec.ts)
— mutação verificada: `workers: 2` o deixa vermelho. Ele lê o arquivo, então
**não** cobre `--workers` na CLI, que sobrescreve sem deixar rastro; o CI não
passa a flag, e é por isso que vale.

## Regras que os Specs Devem Seguir

**Medir o efeito, não o trajeto.** Não conte requisições de browser para
provar que a API não foi chamada: todo o tráfego de API deste app é
server-side, e o filtro casaria vazio em **todos** os cenários — bloqueado e
bem-sucedido. Seria verde por construção.

O par que substitui isso: **F3 afirma que a contagem não sobe, F2 afirma que
ela sobe**, e os dois leem a mesma contagem pela API pública. F3 verde com a
validação desligada significaria que a barreira não é a que segura; F2
vermelho com o redirecionamento quebrado significaria que a tela mente.

**Escopar todo locator de erro.** `page.locator('[role="alert"]')` na página
inteira devolve **3** elementos, um vazio — é a live-region do Next Dev Tools.
Nome de botão é **exato**: `Cadastrar` é substring de `Cadastrando…`.

**Semear pela API, não pela tela.** Estado prévio de um fluxo é criado por
HTTP. Criá-lo navegando mediria o fluxo F2 dentro do F4, e um defeito em F2
derrubaria F4 sem dizer qual dos dois quebrou.

## Enforcement em Camadas

| Camada | Onde | O que mede |
|--------|------|------------|
| Paridade | `check-e2e-flow-coverage.ts` (preflight + CI) | inventário ⇄ specs |
| Fiação | `check-ci-local-e2e.ts` (preflight + CI) | que `ci:local` invoca `test:e2e`, alcança todo pacote de e2e por `--filter`, e que cada `test:e2e` com Playwright tem `pretest:e2e` instalando o browser |
| Execução | `test:e2e` no job `quality` do CI **e** em `pnpm ci:local` (Camada 1, 2026-10-08+) | que os specs passam de verdade |

São **camadas separadas**, e a distinção importa: os dois gates medem
**declaração**, não execução; quem executa é o `test:e2e`. Eles não se provam
passando — se provam **acusando**.

### Como verificar que o gate realmente fecha

Um gate que nunca disparou é indistinguível de um gate que funciona:

```bash
# 1. tire um FLUXO do cabeçalho de um spec
# 2. rode o preflight e veja o VERMELHO nomeando o fluxo
# 3. restaure
```

O mesmo vale para o par F2/F3: desligue o `return` de validação em
`cadastro-usuario-form.tsx` e veja **F3 vermelho e F2 verde** — os dois lados
do par, não um.

## Revisões

| Versão | Data | Mudança |
|---------|------|---------|
| 1.0 | 2026-10-08 | Criação. Inventário F1–F6; gate de paridade; execução no CI. |
| 1.1 | 2026-10-13 | Demanda `login-usuario-senha`: F7 (login) e F8 (rota protegida sem sessão). F1–F6 passam a rodar autenticados pela fixture `auto` `comSessao`; `JWT_SECRET` aleatório por execução no `subirApi`; `SENHA_DE_TESTE` e `emailUnico` exportados de `e2e/support/dados.ts` (`:308` e `:359`) para o spec F7 semear a própria conta. `/users/novo` sai do conjunto protegido — a tela de cadastro deixou de chamar `exigirSessao()`, porque `POST /users` já é público. |
| 1.2 | 2026-10-16 | RBAC (#97): F9–F12 cobrem as quatro telas `/admin/*`, que não tinham spec. `e2e/support/rbac.ts` nasce como **segunda exceção** à regra de `dados.ts` (banco direto só em `limparBase()`) — não existe rota HTTP que crie `isAdmin`, então o banco é a única forma de produzir o pré-requisito. Fixture `comoAdmin` em `support/fixtures.ts` (planta os cookies do admin semeado por cima dos de `comSessao`). |
| 1.3 | 2026-10-16 | O gate passa a reconciliar com um **terceiro** conjunto: as rotas de `apps/web/app/**/page.tsx`. Reconciliar dois conjuntos escritos à mão provava paridade, e paridade não é cobertura — `/me/profile` era a única tela do app sem spec e o preflight estava verde. A coluna `Rota` do inventário passa a ser conferida contra o disco (tela nova sem linha é vermelha, com o path nomeado). F13 fecha a lacuna encontrada por essa própria conferência: `/me/profile` com os quatro estados da tela (admin/bypass, perfil comum, deny-by-default, sem sessão). Contador corrigido: eram "8 rotas, 12 fluxos" e são 9 e 13. |
| 1.4 | 2026-10-18 | F14 cobre `/admin/flags` (feature flags) — a quinta tela `/admin/*` e a primeira cujo spec **não termina na tela**: ele salva pela tela e afirma o efeito **chamando a API** (404 desligada · 403 ligada, com o `title` nomeando quem recusou). O escenario 12 da API escreve a flag no banco e o `lib/flags.spec.ts` prova path contra um cliente mockado; nenhum dos dois via o que o admin marca NA TELA, e essa emenda era o buraco. Contador corrigido: eram "9 rotas, 13 fluxos" e são 10 e 14. MEDIDO 2026-10-18: `next build` **nao** pega uma Server Action sem `'use server'` (build sai 0; o digest `2923057904` so aparece no request, porque a página é `force-dynamic`), e `click()` resolve no despacho — o save precisa ser esperado por **estado**, nao por `waitForTimeout`. |
| 1.5 | 2026-10-19 | F15 cobre a edição de `name`/`description` em `/admin/profiles/[slug]` — a rota de F11, que passa a ter **dois** fluxos. É o primeiro spec do inventário que **lê o Postgres** (`prismaE2E()`) para provar gravação, e a razão está no `<input>`: uncontrolled, ele conserva o que foi digitado depois do re-render, então `toHaveValue` passaria com a escrita perdida. Na tela o spec afirma o `<h1>` (derivado do servidor) e no banco o `name`/`description`. MEDIDO 2026-10-19: foi a primeira execução do `PATCH /admin/profiles/:id` de **sucesso** contra Prisma real — o único PATCH e2e anterior (`11-tenant-isolation`) esperava 403 — e ela **verde**: o caminho de escrita estava sem prova desde que `atualizarPerfil` ganhou o cliente. Segundo caso: perfil `isAdmin` mostra "somente leitura" e não renderiza `input[name="name"]` (`atualizar` recusa `isSystem` **e** `isAdmin`, `profiles.use-cases.ts:268,271`). Contador: 14 → 15 fluxos, com as **10 rotas inalteradas**. |
| 1.6 | 2026-10-21 | F16 cobre o onboarding de empresa, e traz **duas rotas novas**: `/empresa/nova` (criar empresa) e `/convite/[token]` (entrar por convite). É o primeiro fluxo que afirma **para ONDE** o login leva: o destino deixou de ser fixo (`/users`) e passou a depender de a conta pertencer a alguma empresa. O par que segura isso é o mesmo código com decisões opostas — conta própria sem empresa vai criar uma, admin de SISTEMA NÃO vai — e um funil que mandasse todo mundo para `/empresa/nova` passaria no primeiro e falharia no segundo. O perfil `dono` é medido pela **permissão** que só ele tem entre os três da empresa (`admin.manage-profiles`), não pelo rótulo. O F16 também é o primeiro spec que planta o cookie `tenant_id` (`plantarEmpresa`, em `support/fixtures.ts`): sem ele a sessão age no bucket GLOBAL e a listagem volta recortada para a própria linha, sem dizer por quê. MEDIDO 2026-10-21: a e2e F8 mudou de expectativa junto com o produto (a conta sem empresa passou a ser levada a `/empresa/nova`) e o F7 ganhou uma empresa, para continuar medindo o login — o destino de quem TEM empresa é a listagem. Contador: 15 → 16 fluxos e 10 → 12 rotas. |
| 1.7 | 2026-11-09 | F19 cobre o "Sair" — a única ação do app que apaga a sessão, e a única que apaga CHAMANDO a API. O spec segura o refresh token do cookie deixando de renovar (401 `INVALID_TOKEN`), e o CONTROLE — o mesmo token renovando com a sessão viva — é o que impede o 401 de ser indistinguível de "o token nunca valia". O e2e da API (`15-auth-revogacao`) mede a revogação pela API; este mede a emenda, que é o botão. Contador: 18 → 19 fluxos, com as **13 rotas inalteradas**. |
| 1.8 | 2026-11-17 | F20 cobre o detalhe do usuário e as empresas em que ele está — o inventário de tenancy do administrador de SISTEMA na direção de UMA pessoa: a listagem `/users` vira clicável, a pessoa abre o detalhe, e o detalhe mostra as empresas em que ela está inserida em cards clicáveis, cada card abrindo a empresa e os seus membros. O spec segura o PAR RECUSA/LIBERDADE (o clique só existe para o admin de SISTEMA) e semeia a empresa e o dono ANTES da recusa — "não vê o nome" passa no vazio. Contador: 19 → 20 fluxos, e **13 → 15 rotas** (as duas telas novas, `/users/[id]` e `/empresa/[id]`). |
| 1.9 | 2026-11-17 | O ator negativo do F20 passou a ser o **DONO da empresa, com o cookie `tenant_id` plantado** — o caso exato que a tela precisa recusar (o `gerente` tem `isAdmin: true` NA EMPRESA, e o guard da empresa o liberaria). O quase-admin anterior (perfil global sem `isAdmin`, sem vínculo) não era esse caso. ⚠️ **MEDIDO: a escolha do guard NÃO é do e2e.** Mutando o guard de `/users/[id]` de `exigirAdminDoSistema` para `exigirAdmin`, o spec UNIT cai (3 de 7) e o e2e NÃO — as duas recusas (a do guard e o 403 da API) caem na MESMA tela de "Acesso restrito", e o browser não distingue uma da outra. O e2e prova a afirmação de SEGURANÇA (o dono não vê o inventário); o unit prova a ESCOLHA do guard. O texto da convenção também foi corrigido: o que separa o admin de SISTEMA é o `isAdmin` GLOBAL, e NÃO o recorte da listagem (sem `tenant_id`, `GET /users` responde no bucket GLOBAL e mostra a base inteira). Contador: 20 fluxos e 15 rotas, inalterados. |
| 1.10 | 2026-11-17 | F21 cobre o HISTÓRICO de auditoria de UMA pessoa — a mesma tela `/users/[id]`, agora com a seção que mostra TODAS as versões: o nome e o e-mail de CADA versão, quando e quem mudou (pelo nome ATUAL do ator). ⚠️ **O motivo NÃO VIRA COLUNA, e a decisão é MEDIDA**: o `reason` é `null` em quase toda linha — o `DELETE /users/:id` manda `reason: null`, a criação e a renomeação não têm motivo, e só a restauração o grava (e só quando o cliente manda um: MEDIDO 2026-11-17 na revisão do PR #171, o motivo era aceito pelo contrato e DESCARTADO). Uma coluna renderizaria "—" em quase toda linha: ruído que esconde o dado — e o motivo que EXISTE aparece na LINHA do evento (a coluna "O que houve"). ⚠️ O DADO PRECISA EXISTIR: o histórico só tem entradas onde houve mutação, e uma pessoa recém-nascida tem UMA (a criação) — o spec semeia a pessoa e a PESSOA se renomeia com o PRÓPRIO token (`PATCH /users/:id` com `If-Match`), porque o `UserOwnershipGuard` exige que o `:id` da rota seja o `sub` do token; e o que o spec mede são as DUAS entradas, com o nome ANTIGO na criação e o novo na alteração. O par RECUSA/LIBERDADE é o do F20 (o DONO da empresa, com a empresa no cookie, não abre a tela). Contador: 20 → 21 fluxos, com as **15 rotas inalteradas**. |
| 1.11 | 2026-12-01 | O F9 deixa de medir uma TABELA e passa a medir um DRILL-DOWN: `/admin/profiles` virou uma grade de CARDS, e o clique no card do perfil abre as PESSOAS que o têm (`?perfil=`), e o clique na pessoa abre a FICHA dela (`?usuario=`). O spec segura a NAVEGAÇÃO (o `href` do card é o que prova que ele é clicável — um card que é texto passaria num `toHaveText` do `<main>` inteiro) e o FILTRO (a pessoa listada é a que tem o perfil **efetivo no escopo**, o mesmo campo da coluna "Perfil atual" de `/admin/users` — o filtro tem spec próprio em `apps/web/lib/usuarios.spec.ts`). O estado da tela é a QUERY, e não uma rota nova: `/admin/profiles/[slug]` já é a tela de editar o perfil, e o que separa as duas é o parâmetro. ⚠️ O F9 passou a medir os DOIS escopos: o bucket de SISTEMA (sem `tenant_id`, onde o perfil efetivo de cada pessoa é o perfil GLOBAL) e o bucket de EMPRESA (com o cookie, onde o perfil efetivo é o da MEMBERSHIP) — e o segundo é o caso real do produto, porque o `users.profile_id` é nulo para toda conta criada pelo produto. E o F9 ganhou o caso do SCROLL: o clique numa pessoa do fim da lista tem que ALINHAR a ficha no topo da janela (o `#ficha` do link) — a viewport do spec é de 300px porque, com a janela cheia, a página inteira coube e a asserção passaria sem provar nada. Contador: 21 fluxos e 15 rotas, inalterados. |

## Ver Também

- [`cobertura-testes.md`](./cobertura-testes.md) — a cobertura **unitária**;
  a exclusão de `app/**` que aponta para cá é a outra metade desta frase.
- [`ci-defense-in-depth.md`](./ci-defense-in-depth.md) — onde o gate e o
  `test:e2e` entram nas 3 camadas.
- [`guard-classes.md`](./guard-classes.md) — as 7 classes pelas quais um
  controle falha reportando verde.
