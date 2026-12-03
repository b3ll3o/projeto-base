---
name: plano-detalhe-usuario-por-empresa
description: "Plano para abrir a tela `/users/[id]` ao administrador DE EMPRESA (o `gerente`), mantendo as empresas da pessoa em cards: um endpoint novo que devolve a pessoa e as empresas visíveis no escopo do ator, o guard de dois escopos no web, e a inversão do caso negativo do e2e F20. Medido em 2026-12-03: o contrato HTTP foi de 24 paths e 30 operações para 25 e 31; cobertura agregada 87,63%."
version: 1.1.0
updated: 2026-12-03
status: executado
state_snapshot: .agents/runs/state-snapshot-20261203T141816Z-detalhe-usuario-por-empresa.md
---

# Plano — o detalhe de uma pessoa, para o dono da empresa também

> **Demanda:** *"quando acessar /users/[id] deve listar as empresas do usuario, a
> listagem deve ser em card"* — e o gap real medido: a tela **já** lista as
> empresas em card (`apps/web/app/users/[id]/page.tsx:373-405`, PR #170), mas
> **só o administrador do SISTEMA** entra nela (guard
> `exigirAdminDoSistema`, `apps/web/app/users/[id]/page.tsx:209`).
>
> **Uma frase:** *o dono da empresa abre o detalhe de um colega e vê as
> empresas que ele pode ver — e só elas.*

## 1. O ESTADO MEDIDO (AS-IS)

Snapshot:
[`.agents/runs/state-snapshot-20261203T141816Z-detalhe-usuario-por-empresa.md`](../../../.agents/runs/state-snapshot-20261203T141816Z-detalhe-usuario-por-empresa.md).

| fato | valor | onde |
|------|-------|-------|
| a listagem de empresas em card | **já existe** | `apps/web/app/users/[id]/page.tsx:373-405` (grid `sm:grid-cols-2`, `Card` com nome/slug/vínculo) |
| o guard da tela | `exigirAdminDoSistema` — bucket **GLOBAL** | `apps/web/app/users/[id]/page.tsx:209` · `apps/web/app/admin/guard-admin.tsx:178` |
| o portão da API (D2) | `tenantId === null && isAdmin` | `apps/api/src/shared/auth/eh-administrador-de-sistema.ts:63-65` |
| o `isAdmin` do dono | `true` **na empresa** (perfil `gerente`) | `apps/api/src/modules/tenancy/domain/perfis-da-empresa.ts:144` |
| quem abre `/users/[id]` | só o admin do sistema | `apps/web/app/users/page.tsx:224` (`href` do card) |
| endpoint das empresas de UMA pessoa | **não existe** para ator não-D2 | `GET /me/tenants` (só o ator) · `GET /admin/tenancy` (só D2) |
| o caso negativo do e2e | **o dono é o ator recusado** | `apps/web/e2e/f20-admin-usuario-detalhe.spec.ts:103-158` |
| cobertura agregada (baseline) | api 87,63% · web 98,7% | `pnpm test:coverage` |

Três gaps de preparação (nenhum bloqueante): **G-001** o app local está fora do
ar (o `pre-push` roda `ci:boot`); **G-002** `docs/web/rotas.md` está em 300
linhas exatas (teto do `check-doc-size`); **G-003** um endpoint novo muda os
contadores do contrato HTTP afirmados em 6 docs de API.

## 2. A DECISÃO

### 2.1 O que o dono da empresa pode ver — e o que não

O dono da empresa X abre o detalhe de um colega. As empresas da pessoa **que
ele pode ver** são as memberships **dentro do escopo X** — e só elas: a pessoa
pode estar em X e em Y, e **Y não é do escopo dele**. Mostrar Y seria o
vazamento cross-tenant que o repo mede em toda tela de tenancy
(`multi-tenant-audit`, `no_escopo_atual` na RLS).

Então: **o endpoint novo devolve a pessoa e as empresas visíveis NO ESCOPO DO
ATOR**, e quem decide o escopo é o próprio ator:

| ator | escopo da leitura | o que volta |
|------|-------------------|-------------|
| admin do **SISTEMA** | bucket de SISTEMA (todas as empresas) | a pessoa e **todas** as empresas dela — o comportamento de hoje |
| **gerente** da empresa X | escopo de X (RLS) | a pessoa e **X** (se for membro) |
| qualquer outro | — | **403** |

### 2.2 A leitura é UMA, e o escopo decide o filtro

A RLS é a **segunda** linha, e o filtro do escopo vai **no `where`**:

- `tenant_memberships` tem `USING (no_escopo_atual(tenant_id, false))`
  (`apps/api/prisma/migrations/20261020000000_rls_isolation_empresa/migration.sql:185-186`)
  e `users` tem a policy própria `users_leitura` → `usuario_no_escopo(id)`
  (`.../20261020000001_rls_isolation_users/migration.sql:96-97`) — as DUAS
  versões foram substituídas por `20261027000001_papel_de_sistema/migration.sql:135-162`;
- o helper que escolhe a credencial é `comEscopoDeEmpresa(prisma, tenantId, fn)`
  (`apps/api/src/shared/infrastructure/prisma/escopo.ts`): `tenantId === null`
  abre o bucket de SISTEMA (credencial `app_system`), e um uuid de empresa abre
  o escopo da empresa.

⚠️ **A RLS SOZINHA NÃO BASTA** — e o e2e do F20 MEDIU isso: a e2e e a
integração sobem a aplicação com a URI do DONO (superuser), que ignora a RLS
por completo (o mesmo furo que o #118 mediu no login). Com o filtro só na
policy, o dono via as DUAS empresas da pessoa. Por isso o escopo vai **no
`where`** — as memberships da empresa do escopo E a exigência de a pessoa ter
membership nela — que é o "filtro que ninguém pode esquecer porque está no
`where`" (a convenção `dry.md` e o precedente do `perfil` na membership).

⚠️ **Por que NÃO `listarEmpresasDoUsuario` (a porta que já existe):** ela roda
em `comEscopoDeSistema` — o bucket de SISTEMA, que **atravessa empresas**
(`prisma-tenant-membership.repository.ts:216`). Chamá-la com o id de outra
pessoa devolveria as empresas dela em TODAS as empresas: exatamente o vazamento
que a tela precisa evitar. A leitura nova é a MESMA consulta, com o escopo do
ator — e por isso é uma porta nova, com o nome do read model que ela devolve.

### 2.3 O guard do web: DOIS buckets, e o escopo que o guard decide

`exigirAdminDoSistema` lê o bucket GLOBAL; `exigirAdmin` lê o bucket da
empresa da sessão (`guard-admin.tsx:152` e `:178`). Os dois `isAdmin` não são a
mesma pessoa, e um ator pode ser admin em um e não no outro.

⚠️ **A ordem importa:** o bucket GLOBAL é lido PRIMEIRO, e quem é admin global
entra como `sistema` — mesmo tendo cookie de empresa (o cookie não pode
estreitar o admin do sistema: é o que D7 protege no outro lado).

⚠️ E o que o guard devolve é o **escopo**, não um booleano: a tela precisa
saber se lê com header de empresa (bucket da empresa) ou sem ele (bucket de
SISTEMA). O `X-Tenant-Id` é o que decide o lado — e o `JwtAuthGuard` exige
membership para o tenant do header (`jwt-auth.guard.ts:260-268`), então o
header não é capacidade declarada, é escopo validado.

### 2.4 O que NÃO entra

- **O card não abre `/empresa/[id]` no escopo da empresa.** A tela da empresa é
  do admin do SISTEMA (`exigirAdminDoSistema`); um card clicável que leva a
  "Acesso restrito" é pior do que um card que não é link. No escopo da empresa
  o card é card — sem `href`.
- **O histórico continua sendo do admin do SISTEMA.** `GET /admin/users/:id/history`
  é D2; para o dono ele devolve 403 e a tela já sabe o que fazer com 403
  (`Alerta` DENTRO da seção, `page.tsx:563-586`). A pessoa e as empresas
  continuam na tela.
- **A tela `/empresa/[id]` não abre para o dono.** Fora da demanda.
- **Nenhum endpoint novo para "as empresas de uma pessoa" no bucket GLOBAL** —
  o inventário já é isso.

## 3. AS TAREFAS

Composição: **parallel** (T1 API ⟂ T2 web-lib/guard) → **sequential**
(T3 tela → T4 listagem → T5 e2e → T6 docs → T7 versão).

### T1 — API: o endpoint do detalhe da pessoa no escopo do ator

**Contrato:** `GET /api/v1/users/:id/tenants` → `200 UsuarioComEmpresasDto`
(`{ id, nome, email, empresas: [{ id, nome, slug, role, perfil }] }` — o MESMO
tipo do inventário, `packages/shared-types/src/tenant.ts:94-99`); `403` para
quem não é admin; `404` para id que não existe no escopo do ator.

| arquivo | ação |
|---------|------|
| `apps/api/src/modules/tenancy/domain/ports/usuario-com-empresas.port.ts` | **novo** — a porta `detalhar(userId, escopoDoTenant: string \| null)`; o tipo `UsuarioComEmpresas` é o do inventário (importado, não copiado) |
| `apps/api/src/modules/tenancy/infrastructure/persistence/prisma-usuario-com-empresas.repository.ts` | **novo** — `comEscopoDeEmpresa(prisma, escopoDoTenant, …)` + `tx.user.findUnique` com `memberships` aninhadas (o MESMO `select` do inventário, `prisma-admin-tenancy.repository.ts:142-163`) e o `slugEfetivo` como dono do perfil |
| `apps/api/src/modules/tenancy/application/tenancy.use-cases.ts` | **novo método** `detalharUsuario(ator, userId)` — o portão: D2 → escopo `null`; `tenantId !== null && isAdmin` → escopo `ator.tenantId`; o resto → 403. `null` quando a pessoa não existe no escopo |
| `apps/api/src/modules/tenancy/infrastructure/http/tenancy-usuario.controller.ts` | **novo** — `@Controller()` + `@Get('users/:id/tenants')` + `@RequirePermission('admin.manage-users')` + `@ApiBearerAuth()` + `@ApiTags('tenancy')`; o `:id` é validado no **use case** (`UserId.create`), e o critério é **UUID v7** (`UUID_RE` do `UserId`) — o mesmo do histórico, que também valida no use case e não no controller |
| `apps/api/src/modules/tenancy/tenancy.module.ts` | ligar a porta à implementação |

**RED→GREEN:** spec unitário do use case (D2 → escopo sistema; gerente → escopo
da empresa; não-admin → 403; pessoa fora do escopo → `null`); spec de integração
do repositório (o escopo da empresa devolve **só** a membership do escopo — a
prova de que a RLS filtra, com o dado plantado).

**Contrato HTTP:** `pnpm --filter @projeto/api openapi:export` (o
`openapi.json` versionado é comparado com o gerado pelo `check-openapi-contract`).

### T2 — Web: o cliente e o guard de dois escopos

| arquivo | ação |
|---------|------|
| `apps/web/lib/tenancy.ts` | **novo** `listarDetalheDoUsuario(accessToken, id, escopo: 'sistema' \| 'empresa')` — `escopo: 'sistema'` usa o cliente de hoje (sem `X-Tenant-Id`, a regra D7); `escopo: 'empresa'` usa um cliente COM `getTenant` (o `lerTenant()` do cookie). As DUAS chamadas são o MESMO endpoint, e quem muda é o header |
| `apps/web/app/admin/guard-admin.tsx` | **novo** `exigirAdminGlobalOuDaEmpresa(accessToken?)` → `{ bloqueio: false; escopo: 'sistema' \| 'empresa' }` ou o bloqueio. O bucket global primeiro; o da empresa depois; 401 → login, 5xx → serviço fora, 403 → restrito (a tabela de `avaliarAcesso`, que passa a devolver o VEREDITO, e não só a tela) |

⚠️ O `avaliarAcesso` de hoje devolve `{bloqueio, tela}` e perde o **motivo**
(403 vs 5xx). Com dois buckets, "não é admin aqui" e "a API caiu" precisam
ficar distintos — senão o dono recebe "Acesso restrito" com a API fora do ar.
A correção é uma função interna que devolve o veredito
(`liberado` / `negado` / `fora`), e `avaliarAcesso` passa a traduzi-lo em tela.

### T3 — Web: a tela `/users/[id]`

`apps/web/app/users/[id]/page.tsx`:

1. o guard passa a ser `exigirAdminGlobalOuDaEmpresa(accessToken)` — e o
   `escopo` devolvido decide a leitura;
2. **escopo `sistema`**: o caminho de hoje, intacto — `listarInventario` (que
   também é o mapa dos NOMES dos atores do histórico) + `listarHistoricoDoUsuario`;
3. **escopo `empresa`**: `listarDetalheDoUsuario(accessToken, id, 'empresa')` +
   `listarHistoricoDoUsuario` (que volta 403 → `Alerta` na seção);
4. a pessoa sai do **mesmo tipo** nos dois caminhos (`UsuarioComEmpresasDto`),
   então o bloco que renderiza nome/e-mail/cards **não muda**;
5. o `href` do card só existe no escopo `sistema` (item 2.4 do plano);
6. no escopo `empresa`, a seção diz o que a lista é — "as empresas no seu
   escopo" — porque a lista de UM item sem explicação parece o sistema
   inteiro;
7. 404 do endpoint no escopo `empresa` → `notFound()` (a pessoa não está na
   sua empresa — e 404, e não 403, porque 403 confirmaria que a pessoa existe
   em outra empresa).

⚠️ O `Alerta` do histórico no escopo `empresa` precisa dizer a CAUSA:
"o histórico de auditoria é do administrador do sistema" — a mensagem de 403
que já existe ("Você não tem permissão de ler o histórico desta pessoa") é
verdadeira e serve.

### T4 — Web: a listagem `/users` liga o card

`apps/web/app/users/page.tsx`: o `href` do card (`users/page.tsx:224`) passa a
ser ligado quando o ator é admin em **qualquer** dos dois buckets — o dono
precisa de um caminho para a tela, e a listagem dele (o diretório da empresa) é
onde a pessoa está.

### T5 — E2E: o par recusa/liberdade vira TRÊS estados

`apps/web/e2e/f20-admin-usuario-detalhe.spec.ts` — o caso negativo **muda**:
o dono deixou de ser o ator recusado.

1. **admin do sistema** (o caso de hoje, intocado): abre a pessoa, vê as
   empresas em cards clicáveis e chega na empresa;
2. **NOVO — o dono da empresa**: abre o detalhe de um colega, vê o card da
   empresa **dentro do escopo dele** e **não** vê o card de outra empresa da
   mesma pessoa (a prova de que a lista é do escopo, e não do inventário);
3. **NOVO — o membro (não admin) da empresa**: recusado ("Acesso restrito").

⚠️ O membro sem permissão é semeado por CONVITE (`emitirConvite` + aceite) —
o `gerente` do convite é o dono, e o caminho do convite é o que cria o
membro sem `isAdmin` (`apps/web/e2e/f16-onboarding-empresa.spec.ts:123`).

`apps/web/e2e/f21-historico-usuario.spec.ts` — o caso negativo ("o não-admin não
abre") usa o MESMO ator sem permissão da F20: o dono passa a abrir, e quem
continua recusado é o membro.

⚠️ **O inventário de fluxos** (`.agents/specs/conventions/e2e-playwright.md:82-102`)
continua com F20 e F21 — nenhum fluxo NOVO (a rota é a mesma); o que muda é o
ATOR de um dos casos.

### T6 — Docs

| arquivo | ação |
|---------|------|
| `docs/web/rotas.md` | a linha de `/users/[id]` (`:92`) muda (o guard e a lista em cards); **teto de 300 linhas** (G-002) → a prosa nova vai para arquivo irmão |
| `docs/api/tenancy.md` | o endpoint novo na tabela §2 |
| `docs/api/{users,auth,tenancy,profiles,feature-flags,health}.md` | os **contadores** do contrato (24 paths → 25; 30 → 31 operações) e o **contador do BC tenancy** (5 → 6 endpoints) — G-003; o `check-doc-claims` deriva os números do código |
| a mesma prosa dos docs de API | as frases que NAMAM os números antigos ("as outras 22 são auth (4), tenancy (5)…", "18 são de tenancy…", "as 5 rotas", a lista de rotas do BC) — doc que MENTE é P0 (§1.2) |
| `apps/api/openapi.json` | regerado (`openapi:export`) |
| `docs/MONOREPO.md` · `docs/STACK.md` | linha nova de changelog (minor) |
| `AGENTS.md` · `README.md` · `docs/TEMPLATE_USAGE.md` · `docs/STACK.md` · `.agents/specs/conventions/estrutura-e-versionamento.md` | os **6 footers** na MESMA versão |

⚠️ O número do bump é o **primeiro minor depois do 1.42.0** → **1.43.0**.

### T7 — Verificação e versionamento

```bash
pnpm tooling:bump-version 1.43.0     # os 6 footers, de uma vez
pnpm ci:preflight                     # os 57 checks (inclui doc-claims e openapi)
pnpm lint && pnpm typecheck
pnpm test:coverage
pnpm --filter @projeto/web test:e2e   # F20 e F21
pnpm ci:local                         # sobe a app; exige o Postgres local no ar (G-001)
```

⚠️ `ci:boot` (dentro do `ci:local` e do `pre-push`) exige o Postgres local com
porta publicada: `docker start projeto-base-pg-local`. Sem ele, o push é
recusado — e o erro NÃO é o do código.

## 4. O QUE NÃO ENTRA (e por quê)

- **A tela `/empresa/[id]` para o dono** — fora da demanda; o card do escopo da
  empresa não é link.
- **Paginação do detalhe** — a pessoa tem poucas empresas; o inventário do
  sistema continua sendo o que paginaria.
- **Um endpoint para "as empresas de uma pessoa" no bucket GLOBAL** — o
  inventário já é isso, e duplicar seria a segunda fonte da verdade.
- **Trocar o guard do resto de `/admin/*`** — o `/admin/tenancy` continua do
  admin do SISTEMA (o inventário é dele).

## 5. OS GATES

| gate | o que cobra desta demanda |
|------|---------------------------|
| `check-doc-claims` | os contadores do contrato HTTP nos 6 docs de API |
| `check-doc-coverage` / `check-doc-refs` | a rota `/users/[id]` em `docs/web/rotas.md`; links válidos |
| `check-doc-size` | `docs/web/rotas.md` ≤ 300 linhas |
| `check-e2e-flow-coverage` | o inventário de fluxos reconciliado com os cabeçalhos `// FLUXO:` |
| `check-openapi-contract` | `openapi.json` versionado = gerado |
| `check-version-footers` | os 6 footers na mesma versão |
| `tdd-enforcer` | RED antes de GREEN em cada tarefa |
