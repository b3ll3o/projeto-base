---
name: plano-usuario-sempre-em-empresa
description: "Plano para que toda pessoa pertença a uma empresa e tenha perfil nela: a empresa que administra o sistema, o perfil `funcionario` como padrão de toda membership, a recusa de 'sem perfil' na empresa e a tela `/admin/users` no padrão de cards. Medido em 2026-12-14: cobertura agregada api 85,34% e web 97,89%. Revisado por 5 especialistas; v1.1.0 incorpora os 2 P0 e os 21 P1."
version: 1.1.0
updated: 2026-12-14
status: executado
state_snapshot: .agents/runs/state-snapshot-20261214T134929Z-usuario-sempre-em-empresa.md
---

# Plano — toda pessoa em uma empresa, e com perfil nela

> **Demanda:** *"todos os usuários do sistema devem fazer parte de alguma empresa,
> incluindo os admins do sistema, que devem fazer parte da empresa que
> administra o sistema; a parte de atribuir perfil deve seguir o padrão de
> cards do sistema"* — e *"não pode ter funcionário sem perfil na empresa;
> coloque o perfil de funcionário como perfil padrão caso os integrantes da
> empresa não tenham perfil"*.
>
> **Uma frase:** *ninguém é membro sem perfil, e o admin do sistema é gerente
> da empresa que administra o sistema.*

## 1. O ESTADO MEDIDO (AS-IS)

Snapshot:
[`.agents/runs/state-snapshot-20261214T134929Z-usuario-sempre-em-empresa.md`](../../../.agents/runs/state-snapshot-20261214T134929Z-usuario-sempre-em-empresa.md).

| fato | valor | onde |
|------|-------|-------|
| admin do sistema | `tenantId === null && isAdmin` (perfil global `admin` em `users.profile_id`) | `eh-administrador-de-sistema.ts:68-70` |
| empresa do sistema | **não existe**; o seed não cria tenant nem membership | `apps/api/prisma/seed.ts` |
| perfis de toda empresa | `gerente` (`isAdmin`), `coordenador`, `funcionario` | `perfis-da-empresa.ts:139-160` |
| empresa legada | só o perfil `admin`, **sem** o trio | `20261022000001_papel_gerente_legado/migration.sql:22-30` |
| convite aceito | membership com `profile_id` **NULL** (zero permissões) | `prisma-tenant-onboarding.repository.ts:516-527` |
| `criar_membership` | `SECURITY DEFINER` com HMAC; `p_profile_id DEFAULT NULL` | `20261020000004_.../migration.sql:186-260` |
| `save` do usuário | lista `profileId` em **toda** atualização | `prisma-user.repository.ts:142` |
| remover perfil na empresa | `PUT /admin/users/:id/profile` com `profileId: null` grava NULL | `profiles.use-cases.ts:826` |
| tela `/admin/users` | tabela com `<select>` por linha, opção "— sem perfil —" | `apps/web/app/admin/users/page.tsx:83-180` |
| e2e F12 / F17 | `main table tbody tr`; "Admin E2E" **sem empresa** | `f12:21-35`, `f17:93-95` |

Gaps do snapshot que tocam o plano: **G-002** app local fora do ar (o pre-push
roda `ci:boot`); **G-003** `docs/web/rotas.md` em 300 linhas exatas; **G-004**
os specs de integração que criam membership sem perfil.

## 2. A DECISÃO

### 2.1 O que é a "empresa que administra o sistema"

Coluna `tenants.administradora_do_sistema` (`BOOLEAN NOT NULL DEFAULT false`) com
índice único parcial — só uma empresa pode ser `true`. A migration de dados cria
a empresa (`Administração do Sistema`, slug `sistema`) com o trio de perfis.

A coluna é **imune à aplicação**: `REVOKE UPDATE ON tenants` dos dois papéis e
`GRANT UPDATE` só das colunas que já existiam. Um `REVOKE` de coluna não
subtrai um `GRANT` de tabela (precedente em `20261020000005:88-91`).

O **admin do sistema continua sendo o do bucket global** (`tenantId === null &&
isAdmin`): a sessão dele segue sem `X-Tenant-Id`, senão as rotas de sistema
responderiam 403. O login confere o `isAdmin` global **antes** da lista de
empresas (`apps/web/app/login/actions.ts:144-149`), então a membership nova não
muda o destino — e `login/actions.ts` não muda.

### 2.2 Onde a regra mora: no banco

As duas regras são invariantes de dado, e o banco é o único lugar que nenhum
caminho contorna:

1. **Membership nasce com perfil.** `criar_membership` resolve `p_profile_id`
   NULL para o perfil `funcionario` **da empresa do argumento**
   (`tenant_id = p_tenant_id AND slug = 'funcionario'`); a coluna
   `tenant_memberships.profile_id` vira `NOT NULL`.
2. **Admin do sistema é membro da empresa administradora.** Um trigger
   `AFTER INSERT OR UPDATE OF profile_id ON users` (`SECURITY DEFINER`) faz o
   upsert da membership de `gerente` quando o perfil passa a ser **global**
   (`tenant_id IS NULL`) com `is_admin`. Cobre o seed e a rota
   `PUT /admin/users/:id/profile` sem header.

Três guardas que a revisão exigiu:

- **A assinatura HMAC cobre o `p_profile_id` cru.** `v_corpo` é montado antes
  de resolver o padrão; resolver antes faria todo convite morrer com
  `42501 assinatura invalida`.
- **O trigger nunca levanta exceção.** `save` lista `profile_id` em toda
  escrita de usuário (renomear, trocar e-mail, soft-delete, restore): um `RAISE`
  viraria lockout de conta. Sem empresa administradora ou sem `gerente`, ele
  **não vincula** — e a ausência é asserção de teste, não silêncio.
- **O perfil gravado é o `gerente` da administradora, nunca `NEW.profile_id`.**
  Um dono de empresa consegue escrever `users.profile_id` = `gerente` dele
  (R1/R2 só barram perfil alheio); sem o predicado `tenant_id IS NULL`, isso
  viraria escalada para dentro da empresa do sistema.

### 2.3 O que a API muda

`PUT /admin/users/:id/profile` **com `X-Tenant-Id`** e `profileId` nulo ou
ausente passa a responder **400** — não existe "sem perfil" dentro da empresa.
Sem header (bucket global), `null` continua válido: `users.profile_id` NULL é o
estado normal de quem tem perfil só por empresa.

### 2.4 O que a tela muda

`/admin/users` passa de tabela para **cards** (`components/ui/card.tsx`), como
`/admin/profiles`, `/users` e `/empresa/[id]`. No escopo `empresa` o `<select>`
não oferece "— sem perfil —"; no escopo `sistema` continua oferecendo.

### 2.5 O que fica fora

- `POST /users` sem `destino` continua criando conta solta (decisão de produto):
  o login leva a `/empresa/nova`. A regra vale para todo dado existente e para
  todo caminho com destino.
- `users.profile_id` (perfil global) continua anulável.
- A sessão do admin do sistema continua sem empresa.

## 3. AS TASKS

> TDD em todas: o teste vermelho primeiro. Comandos de verificação:
> `pnpm --filter @projeto/api typecheck`, `test:unit`, `test:integration`,
> `test:e2e`; `pnpm --filter @projeto/web test` e `test:e2e`.

### Task 1 — a empresa administradora e o perfil obrigatório no banco

**Files:**

- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261214000000_empresa_administradora_do_sistema_coluna/migration.sql`
- Create: `apps/api/prisma/migrations/20261214000001_empresa_administradora_do_sistema_backfill/migration.sql`
- Create: `apps/api/prisma/migrations/20261214000002_membership_perfil_obrigatorio/migration.sql`
- Modify: `apps/api/test/testcontainers-helper.ts` (`cleanDatabase`)
- Test: `apps/api/src/modules/tenancy/infrastructure/persistence/tenancy-migration.integration.spec.ts`

- [ ] **Passo 1 — os testes vermelhos** em `tenancy-migration.integration.spec.ts`.
  Fixture: helper local que cria a empresa administradora (tenant com
  `administradoraDoSistema: true` + trio + autorizações) e helper de assinatura
  HMAC copiado de `prisma-rls.integration.spec.ts:1258-1270`. Casos:

  1. `criar_membership(user, tenant, 'member', NULL, assinatura)` grava o
     `funcionario` **daquela** empresa (e não o de outra).
  2. `INSERT` cru em `tenant_memberships` sem `profile_id` é recusado (23502).
  3. `UPDATE tenant_memberships SET profile_id = NULL` é recusado.
  4. empresa sem perfil `funcionario`: `criar_membership` com NULL falha com
     mensagem nomeada.
  5. `user.update({ profileId: adminGlobal })` cria a membership de `gerente` na
     administradora; quem já era membro com outro perfil vira `gerente`; quem já
     é `gerente` não muda; repetir não duplica.
  6. perfil global sem `is_admin` (`viewer`) não cria membership; perfil de
     **empresa** com `is_admin` (o `gerente` da ACME) **não** cria membership.
  7. conta soft-deleted não é vinculada; `save` que só troca o nome (com
     `profile_id` na lista do `UPDATE`) não falha.
  8. sem empresa administradora, promover a admin global **não vincula e não
     falha**.
  9. a administradora é única: o segundo `INSERT ... true` viola o índice.
  10. backfill (o arquivo da migration 2 aplicado por `$executeRawUnsafe`):
      usuário solto vira `member`/`funcionario`; admin global vira
      `gerente`/`gerente` (mesmo quem já era membro de outra empresa); membership
      com `profile_id` NULL ganha o `funcionario` da própria empresa; empresa
      legada sem trio ganha o trio; soft-deleted fica de fora; aplicar 2× não
      muda nenhuma contagem.
  11. `cleanDatabase` preserva a administradora e o trio, e apaga todo o resto.

  Rodar: `pnpm --filter @projeto/api test:integration -- tenancy-migration`
  Esperado: vermelho.

- [ ] **Passo 2 — migration 1 (modelo).**

  ```sql
  ALTER TABLE "tenants" ADD COLUMN "administradora_do_sistema" BOOLEAN NOT NULL DEFAULT false;

  CREATE UNIQUE INDEX "tenants_administradora_do_sistema_unica"
    ON "tenants" ("administradora_do_sistema")
    WHERE "administradora_do_sistema";

  REVOKE UPDATE ON "tenants" FROM app_runtime, app_system;
  GRANT UPDATE ("name", "updated_at", "version") ON "tenants" TO app_runtime, app_system;
  ```

- [ ] **Passo 3 — migration 2 (dados).** Um único bloco `DO $$ … $$;` — o spec
  de migration aplica o arquivo inteiro por `$executeRawUnsafe`, e vários
  statements na mesma chamada não é comportamento confirmado. Na ordem:

  1. `SELECT id INTO v_empresa FROM tenants WHERE administradora_do_sistema`;
     se NULL e existe `slug = 'sistema'` que não é administradora → `RAISE`; se
     não existe, `INSERT` com `id, name, slug, administradora_do_sistema,
     created_at, updated_at, version` (`gen_random_uuid()`, `now()`, `1`) —
     `tenants.id` e `updated_at` não têm default.
  2. o trio (`gerente`/`coordenador`/`funcionario`, `is_system = true`) em
     **todo** tenant sem `funcionario`, por `CROSS JOIN (VALUES …)` com
     `ON CONFLICT DO NOTHING`.
  3. as autorizações do trio (`gerente`: as 8 chaves de
     `permissions-catalog.ts`; `coordenador`: `users.read`, `users.write`,
     `audits.read`; `funcionario`: `users.read`), `ON CONFLICT DO NOTHING`.
  4. quem não tem membership e não está soft-deleted entra na administradora
     como `member`/`funcionario`, `ON CONFLICT DO NOTHING`.
  5. `UPDATE tenant_memberships m SET profile_id = p.id, updated_at = now()
     FROM profiles p WHERE m.profile_id IS NULL AND p.tenant_id = m.tenant_id
     AND p.slug = 'funcionario'`.
  6. **depois** do 4 e do 5: todo usuário não apagado cujo `users.profile_id` é
     global com `is_admin` vira `gerente`/`gerente` na administradora, com
     `ON CONFLICT (user_id, tenant_id) DO UPDATE SET profile_id = EXCLUDED.profile_id,
     role = 'gerente', updated_at = now() WHERE tenant_memberships.profile_id IS
     DISTINCT FROM EXCLUDED.profile_id OR tenant_memberships.role IS DISTINCT FROM
     EXCLUDED.role`.

- [ ] **Passo 4 — migration 3 (restrição).**
  - `CREATE OR REPLACE FUNCTION criar_membership` repetindo **literalmente** a
    assinatura, `LANGUAGE plpgsql`, `SECURITY DEFINER` e
    `SET search_path = public, pg_temp` (omitir qualquer um derruba o
    `search_path` fixado ou o GRANT). Corpo idêntico até a conferência da
    assinatura, com `v_corpo := corpo_de_membership(p_user_id, p_tenant_id,
    p_role, p_profile_id)` usando o argumento **cru**; só então
    `IF p_profile_id IS NULL THEN SELECT id INTO v_perfil FROM profiles WHERE
    tenant_id = p_tenant_id AND slug = 'funcionario'; IF v_perfil IS NULL THEN
    RAISE EXCEPTION 'empresa sem perfil funcionario: a membership nao pode
    nascer sem perfil' USING ERRCODE = '23514'; END IF; END IF;` e o `INSERT`
    com `v_perfil`.
  - `DO $$ … END $$` que aborta com mensagem nomeada se restar
    `profile_id IS NULL`; depois
    `ALTER TABLE "tenant_memberships" ALTER COLUMN "profile_id" SET NOT NULL;`.
  - a função e o trigger do §2.2, item 2, com `RETURN NULL` em todos os ramos
    de saída, `NEW.deleted_at IS NULL` na guarda, `role = 'gerente'` e
    `id, created_at, updated_at, version` explícitos no `INSERT`
    (`tenant_memberships.id` e `updated_at` não têm default).

- [ ] **Passo 5 — schema.** `Tenant.administradoraDoSistema Boolean
  @default(false) @map("administradora_do_sistema")` (comentando que o índice
  parcial não é expressável no Prisma); `TenantMembership.profileId String
  @map("profile_id") @db.Uuid` **e** `profile Profile @relation(...)` — os dois,
  senão `prisma validate` acusa relação opcional com campo obrigatório. Rodar
  `pnpm --filter @projeto/api exec prisma validate` e `db:generate`.

- [ ] **Passo 6 — `cleanDatabase`.** `tenant.deleteMany({ where:
  { administradoraDoSistema: false } })` e `profile.deleteMany({ where: { NOT:
  { tenant: { administradoraDoSistema: true } } } })`. A administradora é parte
  do schema, não dado de teste: todo spec passa a ter o mesmo estado de
  produção. As asserções de contagem total (`tenant.count()`, `profile.count()`)
  que quebrarem passam a filtrar `administradoraDoSistema: false` — registrar
  cada uma.

- [ ] **Passo 7 — commit** `feat(tenancy,db): a empresa administradora existe e nenhuma membership nasce sem perfil`.

### Task 2 — a API recusa "sem perfil" na empresa, e a suíte volta a ficar verde

**Files:**

- Modify: `apps/api/src/modules/profiles/application/profiles.use-cases.ts:727-843`
- Modify: `apps/api/src/modules/tenancy/domain/ports/tenant-membership-repository.port.ts`
- Modify: `apps/api/src/modules/tenancy/infrastructure/persistence/prisma-tenant-membership.repository.ts:119-174`
- Modify: `apps/api/src/modules/tenancy/domain/ports/tenant-onboarding.port.ts`,
  `prisma-tenant-onboarding.repository.ts:524-526`
- Modify: `apps/api/src/modules/profiles/infrastructure/http/admin-users.controller.ts`
- Test: `apps/api/src/modules/profiles/application/profiles.use-cases.spec.ts`,
  `apps/api/src/**/*.integration.spec.ts`, `apps/api/test/e2e/scenarios/*.e2e.spec.ts`

- [ ] **Passo 1 — testes vermelhos.** Unit: com `ator.tenantId` preenchido e
  `profileId` `null`, `atribuirProfileAoUser` lança 400 (`VALIDATION_ERROR`) e
  **não** chama `memberships.atribuirPerfil`; sem header, `null` continua
  passando. O caso R4 de `profiles.use-cases.spec.ts:1599-1610`, que usa `null`
  para medir o lockout, passa a usar um perfil não-admin da empresa. O duplo de
  `atribuirPerfil` (`:234-243`) muda de assinatura.

- [ ] **Passo 2 — o 400.** Em `atribuirProfileAoUser`, depois da trava R5:

  ```ts
  if (ator.tenantId !== null && profileIdStr === null) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      detail: 'toda pessoa da empresa tem um perfil: informe profileId',
    });
  }
  ```

  `@ApiResponse({ status: 400 })` no handler (aditivo: o `PUT` não declara
  resposta default).

- [ ] **Passo 3 — a porta.** `atribuirPerfil(userId, tenantId, profileId: string)`
  no port e no repositório; o guarda `if (profileId !== null)` sai.

- [ ] **Passo 4 — a suíte.** Todo `tenantMembership.create`/`createMany` passa a
  informar perfil, e as expectativas de `profileId` nulo após aceite passam a
  afirmar o `funcionario` — em
  `prisma-tenant-onboarding.repository.integration.spec.ts:601,688,758,793,884,917,943,989`,
  `prisma-tenant-membership.repository.integration.spec.ts:157,248` (o caso
  "sem perfil vai para o fim" deixa de existir: renomear para o que ele passa a
  medir), `prisma-rls.integration.spec.ts:151,793,951,1218`,
  `prisma-audit.service.integration.spec.ts:548`, `email-outbox-isolamento.integration.spec.ts:76`,
  `invariantes-da-conta-no-banco.integration.spec.ts:842`,
  `prisma-user.repository.integration.spec.ts:579-590`,
  `apps/api/test/e2e/scenarios/12-onboarding.e2e.spec.ts:159,477` e
  `11-tenant-isolation.e2e.spec.ts:249,271`. Rodar a suíte e corrigir o que
  mais aparecer.

- [ ] **Passo 5 — comentários que passam a mentir.** Os que dizem que convite
  entra "sem perfil" / "NULL = zero permissões" (onboarding repo, os dois ports,
  `schema.prisma`) e os que dizem que o admin do sistema "não pertence a
  empresa nenhuma" (`apps/web/app/login/actions.ts`, `perfis-da-empresa.ts`,
  `f16-onboarding-empresa.spec.ts:217-219`). Editar a afirmação falsa; não
  encurtar o resto.

- [ ] **Passo 6 — verde.** `typecheck`, `test:unit`, `test:integration` e
  `test:e2e` do pacote `api`.

- [ ] **Passo 7 — commit** `feat(profiles,api): dentro da empresa ninguém fica sem perfil`.

### Task 3 — a tela `/admin/users` no padrão de cards

**Files:**

- Modify: `apps/web/app/admin/users/page.tsx`
- Create: `apps/web/app/admin/users/page.spec.tsx`

- [ ] **Passo 1 — spec vermelho** (padrão de mock de
  `apps/web/app/admin/profiles/page.spec.tsx` + `next/cache` de
  `admin/flags/page.spec.tsx:32`): a lista é `<ul aria-label="Pessoas e o perfil
  atribuído a cada uma">` de `<li>` com `Card` (sem `href`) e um `<form>` por
  card; no escopo `empresa` não existe a opção "— sem perfil —" e, quando o
  perfil efetivo não está na lista, existe uma opção **selecionável** "— perfil
  global —" com `value=""`; no escopo `sistema` a opção "— sem perfil —" existe;
  para todo card, `input[name=profileIdAtual].value === select.value` (é o que
  garante o no-op de "Salvar sem tocar"). Nenhum spec do repo dispara Server
  Action de página renderizada — não afirmar o disparo sem provar antes.

- [ ] **Passo 2 — a página.** `<ul aria-label="Pessoas e o perfil atribuído a
  cada uma" className="mt-6 grid gap-3 sm:grid-cols-2">`, `<li className="min-w-0">`,
  `Card titulo={u.nome}` com o e-mail (`wrap-anywhere text-xs
  text-muted-foreground`), o perfil atual (`<code>{slug}</code>`, ou
  `sem perfil` no escopo sistema, ou `perfil global` no escopo empresa quando há
  perfil fora da lista) e o `<form className="mt-3 flex flex-wrap items-center
  gap-2">` com o `<select className={`${CLASSE_CONTROLE_COMPACTO} max-w-full`}>`
  e o `Botao` "Salvar" (`aria-label={`Salvar perfil de ${u.email}`}`). Lista
  vazia → `EstadoVazio`. Manter o aviso de truncagem, o `exigirAdmin()`, o
  `telaDaFalhaDeLeitura` e o `revalidatePath`.

- [ ] **Passo 3 — verde.** `pnpm --filter @projeto/web test`.

- [ ] **Passo 4 — commit** `feat(profiles,web): a atribuição de perfil segue o padrão de cards`.

### Task 4 — e2e

**Files:** `apps/web/e2e/f12-admin-usuarios.spec.ts`, `f17-admin-tenancy.spec.ts`,
`f11-admin-perfil-detalhe.spec.ts` (comentário), `support/dados.ts`,
`.agents/specs/conventions/e2e-playwright.md`

- [ ] **Passo 1.** F12 passa a localizar o card por
  `itensDaLista(page).filter({ hasText: alvo.email })`; perfil atual por
  `card.locator('code')` e `card.getByText('sem perfil', { exact: true })`; a
  recusa mede `main ul > li` com `toHaveCount(0)` (sem tabela, o `main table`
  passaria no vazio).
- [ ] **Passo 2.** Novo teste no escopo **empresa**: gerente criado por
  `POST /users { destino: { tipo: 'empresa', … } }` (parâmetro opcional
  `destino` em `criarUsuario`), membro semeado pelo caminho do produto
  (`emitirConvite` + `aceitarConvite`, `support/dados.ts:751,792`); a tela
  mostra `funcionario`, não oferece "— sem perfil —", e a troca para
  `coordenador` persiste sem reload.
- [ ] **Passo 3.** F17: o `Admin E2E` agora é gerente da administradora —
  afirmar a empresa no lugar de "sem empresa". Rodar
  `pnpm --filter @projeto/web test:e2e` e corrigir o que mais quebrar. Trocar
  a prosa da linha F12 do inventário **no lugar** (o arquivo está em 300
  linhas).
- [ ] **Passo 4 — commit** `test(web,e2e): o F12 mede cards e o perfil padrão da empresa`.

### Task 5 — documentação

**Files:** `docs/adr/0015-toda-pessoa-em-empresa-com-perfil.md` (novo),
`docs/system-design/dados.md`, `docs/api/profiles.md`, `docs/web/rotas.md`,
`GLOSSARY.md`, `docs/como-rodar.md`

- [ ] **Passo 1.** ADR novo: a decisão da §2, o que ficou fora e por quê.
- [ ] **Passo 2.** Atualizar o que afirma o estado antigo: `profile_id` anulável
  em `tenant_memberships`, "sem perfil" na empresa, admin do sistema sem
  empresa. `docs/web/rotas.md` está no teto (G-003): trocar linhas, não
  acrescentar. `docs/como-rodar.md` §1.7: a ordem é `migrate deploy` → seed.
- [ ] **Passo 3.** `pnpm ci:preflight` (cobre tamanho, claims, refs e rodapés
  de versão).
- [ ] **Passo 4 — commit** `docs: toda pessoa pertence a uma empresa e tem perfil nela`.

### Task 6 — verificação, commit, push e PR

- [ ] `pnpm ci:local` (com `docker start projeto-base-pg-local` antes — G-002).
- [ ] Revisão do diff por especialista que não implementou; corrigir.
- [ ] Commit, push da branch `feature/usuario-sempre-em-empresa` e PR com o
  corpo no padrão do repo, declarando: o desvio consciente de §2.5, a migration
  de dados no mesmo PR que a de modelo, e o que não foi verificado.

## 4. RISCOS

| risco | mitigação |
|-------|-----------|
| `criar_membership` com assinatura cobrindo NULL e perfil efetivo diferente | `v_corpo` é montado com o argumento cru; a substituição é do dono do banco, dentro da função |
| trigger em `users` falha em escrita que não é promoção | ele nunca levanta; sem administradora, não vincula (teste 8) |
| trigger linking um perfil de empresa | o predicado exige `tenant_id IS NULL AND is_admin`; o perfil gravado é o `gerente` da administradora |
| `SET NOT NULL` aborta em empresa legada sem `funcionario` | o backfill cria o trio em todo tenant sem `funcionario`, e a migration 3 aborta com mensagem nomeada antes do `ALTER` |
| `SET NOT NULL` quebra convite durante o deploy | a função resolve o padrão antes do `INSERT`: código velho e banco novo convivem |
| `REVOKE UPDATE ON tenants` quebra escrita existente | nenhum `tenant.update` em `src`, `test` ou `e2e` (medido); as suítes provam |
| `cleanDatabase` preservando a administradora muda contagens | as asserções de total passam a filtrar `administradoraDoSistema: false`, uma a uma |
| `docs/web/rotas.md` e `e2e-playwright.md` no teto de 300 linhas | troca de linhas, não acréscimo |
