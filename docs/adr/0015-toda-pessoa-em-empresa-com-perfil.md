# ADR-0015: Toda pessoa pertence a uma empresa e tem perfil nela

- **Status:** Aceito
- **Data:** 2026-12-14
- **Decisores:** Equipe de arquitetura + agents especialistas
- **Specs relacionadas:** [ADR-0004](./0004-tenancy-multi-empresa.md) · [ADR-0005](./0005-rbac-por-perfil.md)
- **ADR anterior:** [0014-email-transacional.md](./0014-email-transacional.md)
- **Plano:** [`docs/superpowers/plans/2026-12-14-usuario-sempre-em-empresa.md`](../superpowers/plans/2026-12-14-usuario-sempre-em-empresa.md)

## Contexto

A demanda: *"todos os usuários do sistema devem fazer parte de alguma empresa,
incluindo os admins do sistema, que devem fazer parte da empresa que administra
o sistema"*, *"não pode ter funcionário sem perfil na empresa; coloque o perfil
de funcionário como perfil padrão caso os integrantes da empresa não tenham
perfil"*, e a tela de atribuir perfil no padrão de cards.

O estado medido em 2026-12-14:

| fato | valor |
|------|-------|
| admin do sistema | `tenantId === null && isAdmin` — perfil global `admin` em `users.profile_id`; **não existe** empresa do sistema |
| convite aceito | membership com `profile_id` **NULL** = zero permissões |
| empresa legada | só o perfil `admin`, sem o trio `gerente`/`coordenador`/`funcionario` |
| `PUT /admin/users/:id/profile` com `X-Tenant-Id` | `profileId: null` **remove** o perfil da empresa |
| `save` do usuário | lista `profile_id` em **toda** escrita (renomear, trocar e-mail, soft-delete) |

## Decisão

### 1. A empresa que administra o sistema

`tenants.administradora_do_sistema` (`BOOLEAN NOT NULL DEFAULT false`) com
índice único parcial — só uma empresa pode ser `true`. A migration de dados cria
a empresa (`Administração do Sistema`, slug `sistema`) com o trio de perfis. A
coluna é imune à aplicação: `REVOKE UPDATE ON tenants` dos papéis `app_runtime`
e `app_system`, e `GRANT UPDATE` só das colunas que já existiam — um `REVOKE` de
coluna não subtrai um `GRANT` de tabela.

O **admin do sistema continua sendo o do bucket global**: a sessão dele segue
sem `X-Tenant-Id`, senão `ehAdministradorDeSistema` seria falso e as rotas de
sistema responderiam 403. A membership na empresa administradora é o vínculo; o
login confere o `isAdmin` global antes da lista de empresas e não muda.

### 2. As duas regras moram no banco

São invariantes de dado, e o banco é o único lugar que nenhum caminho contorna.

**Membership nasce com perfil.** `criar_membership` resolve `p_profile_id` NULL
para o perfil `funcionario` **da empresa do argumento**; a coluna
`tenant_memberships.profile_id` vira `NOT NULL`. A assinatura HMAC continua
cobrindo o `p_profile_id` **cru** — o corpo é montado antes de resolver o
padrão, senão todo convite morreria com `42501`.

**Admin do sistema é gerente da empresa administradora.** Um trigger
`AFTER INSERT OR UPDATE OF profile_id ON users` (`SECURITY DEFINER`) faz o
upsert da membership de `gerente` quando o perfil passa a ser **global**
(`tenant_id IS NULL`) com `is_admin`. Cobre o seed e a rota
`PUT /admin/users/:id/profile` sem header. O perfil gravado é o `gerente` da
administradora, nunca `NEW.profile_id`: um dono de empresa consegue escrever
`users.profile_id` = `gerente` dele, e sem o predicado `tenant_id IS NULL` isso
viraria escalada para dentro da empresa do sistema.

O trigger **nunca levanta exceção**: `save` lista `profile_id` em toda escrita
de usuário, e um `RAISE` viraria lockout de conta. Sem empresa administradora
ou sem `gerente`, ele não vincula.

**Quem deixa de ser admin do sistema sai da empresa administradora.** O mesmo
trigger remove o vínculo de `gerente` quando o perfil global deixa de ser
`is_admin` (migration `20261214000003`, aditiva). Sem o ramo da demissão, o
ex-admin continuaria `gerente` da empresa que administra o sistema, e o login —
que para quem não é admin global escolhe a primeira empresa da lista — o
levaria para lá com `isAdmin` no escopo dela. A conta continua; sem empresa, o
login a leva a criar uma. Só sai o vínculo com a forma que a promoção cria
(`role = 'gerente'` e o perfil `gerente` da administradora).

**A demissão é decidida antes da guarda de `deleted_at`** (migration
`20261214000004`, aditiva). Soft-delete e troca de perfil na MESMA escrita
(`save` lista `profile_id`) saíam pela guarda, e o vínculo nunca era removido;
o restore, que repete o perfil, sai pela guarda de cima — e o ex-admin ficava
na empresa do sistema. A conta apagada continua não sendo promovida; só a
demissão vem antes. A mesma migration estreita `criar_membership`: o perfil
EXPLÍCITO tem de ser da empresa do argumento ou global, o mesmo conjunto que a
leitura e a escrita aceitam — a função é `SECURITY DEFINER`, e a RLS não barra
quem a função já é.

Essas duas correções não podiam ser feitas editando a `20261214000002` e a
`20261214000003`: MEDIDO em 2026-12-15, `prisma migrate deploy` com o arquivo
editado responde `No pending migrations to apply` e sai com 0 — quem já
aplicou não recebe a função nova, em silêncio. A exceção é o `UPDATE` de
reparo na `20261214000002`: ele só alcança quem ainda não a aplicou —
exatamente quem está na janela do deploy —, e em quem já aplicou é inócuo (a
coluna já é `NOT NULL`).

### 3. A API recusa "sem perfil" dentro da empresa

`PUT /admin/users/:id/profile` **com `X-Tenant-Id`** e `profileId` nulo ou
ausente responde `400 VALIDATION_ERROR`. Sem header, `null` continua válido:
`users.profile_id` NULL é o estado normal de quem tem perfil só por empresa.

### 4. A tela `/admin/users` segue o padrão de cards

A lista passa de tabela para `Card` (`components/ui/card.tsx`), como
`/admin/profiles`, `/users` e `/empresa/[id]`. No escopo da empresa o `<select>`
não oferece "— sem perfil —" como remoção; no escopo do sistema continua
oferecendo. Na empresa a opção vazia só aparece, sem efeito (`value=""`), para
rotular quem não tem perfil na lista — perfil global ou fora da empresa.

## O que ficou fora

- **`POST /users` sem `destino` continua criando conta solta** (decisão de
  produto): o login leva a `/empresa/nova`. A regra vale para todo dado
  existente e para todo caminho com destino.
- **`users.profile_id`** (perfil global) continua anulável.
- **A empresa administradora não pode ser apagada** por caminho da aplicação —
  nada no produto apaga empresa.
- **O reparo de `profile_id` não bumpa `version`** (passo 5 da
  `20261214000001` e o `UPDATE` da `20261214000002`): a coluna não é usada
  para lock na membership.
- **O passo 3 da `20261214000001` alcança um `gerente` pré-existente** de
  empresa sem `funcionario`: ele ganha as chaves do catálogo que ainda não
  tinha (`ON CONFLICT DO NOTHING`, só acrescenta). O produto cria o trio
  sempre junto, então o estado não existe hoje.

## Consequências

- O backfill (migration `20261214000001`) vincula à administradora todo usuário
  sem empresa que não esteja apagado — `member`/`funcionario` —, promove a
  `gerente` todo admin global e cria o trio em toda empresa que ainda não tenha
  `funcionario`. É a decisão de produto para o dado legado.
- `cleanDatabase` (testes) preserva a administradora e o trio: ela é parte do
  schema, e todo spec passa a ter o mesmo estado de produção.
- `tenant_memberships.profile_id` obrigatório quebrou a leitura que filtrava
  `profileId: { not: null }` e a relação `profile` sob RLS (o Prisma lança
  quando a policy esconde a linha) — as duas foram corrigidas.

## Referências

- [`apps/api/prisma/migrations/20261214000000_empresa_administradora_do_sistema_coluna/`](../../apps/api/prisma/migrations/20261214000000_empresa_administradora_do_sistema_coluna/)
- [`apps/api/prisma/migrations/20261214000001_empresa_administradora_do_sistema_backfill/`](../../apps/api/prisma/migrations/20261214000001_empresa_administradora_do_sistema_backfill/)
- [`apps/api/prisma/migrations/20261214000002_membership_perfil_obrigatorio/`](../../apps/api/prisma/migrations/20261214000002_membership_perfil_obrigatorio/)
- [`apps/api/prisma/migrations/20261214000003_demissao_desvincula_administrador/`](../../apps/api/prisma/migrations/20261214000003_demissao_desvincula_administrador/)
- [`apps/api/prisma/migrations/20261214000004_perfil_explicito_e_demissao_de_apagado/`](../../apps/api/prisma/migrations/20261214000004_perfil_explicito_e_demissao_de_apagado/)
- [`docs/api/profiles.md`](../api/profiles.md) — o contrato do `PUT`.

---

**Mantido por:** projeto-base contributors
**Licença:** MIT
**Versão do documento:** 1.1.0
