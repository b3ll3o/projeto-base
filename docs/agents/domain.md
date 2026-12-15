# Domain Docs

> Gerado por `/setup-matt-pocock-skills` e **versionado desde então**. Re-rodar a skill
> sobrescreve este arquivo pelo template em inglês e leva junto a lista de ADRs.

Como as skills de engenharia devem consumir a documentação de domínio deste repo.

## Antes de explorar, leia estes

- **`GLOSSARY.md`** na raiz do repo — glossário e termos canônicos. **Existe**
  desde a v1.30.0 do template: [`GLOSSARY.md`](../../GLOSSARY.md) é a fonte do
  vocabulário do domínio (termo, definição e o caminho real onde ele aparece).
  Ele é criado **lazy** — um termo entra quando é de fato resolvido, e quem
  sugere a entrada é o
  [`glossary-specialist`](../../.agents/agents/glossary-specialist.md) (item 3 do kit).
  (Nome canônico **a partir da v1.3.0** do plugin; até a 1.2.3 o arquivo se chamava
  `CONTEXT.md`. As duas versões estão em disco, mas a carregada nesta sessão é a
  **1.3.1** — MEDIDO em `~/.claude/plugins/cache/claude-plugins-official/mattpocock-skills/`,
  que lista `1.2.3` e `1.3.1`. Então `domain-modeling` escreve `GLOSSARY.md`, e o
  `git mv CONTEXT.md GLOSSARY.md` só se aplica a uma sessão que carregue a 1.2.3.
  O `GLOSSARY.md` está na raiz; o `CONTEXT.md` não está.)
- **`docs/adr/`** — decisões arquiteturais registradas. **Este é o índice
  canônico dos ADRs**: ele lista **o que existe**; o
  [system design](../system-design/README.md) lista **o que cada um
  desenha**.
  - `0001-arquitetura-ddd-hexagonal-auditoria.md` — boundary `domain/application/infrastructure`
  - `0002-autenticacao-jwt-argon2.md` — auth, sessão, hashing de senha
  - `0003-backends-locais-de-telemetria.md` — stack de telemetria e backends locais
  - `0004-tenancy-multi-empresa.md` — tenancy por membership, escopo de banco + RLS, bucket de sistema por credencial
  - `0005-rbac-por-perfil.md` — RBAC por perfil, `isAdmin` como bypass, catálogo de permissões em código, perfil por membership
  - `0006-feature-flags-como-excecao.md` — a tabela de flags guarda só as exceções; bloqueio responde 404 genérico
  - `0007-refresh-token-revogavel.md` — o refresh token ganha `jti`, rotação, logout e detecção de replay
  - `0008-camada-de-binding-do-claude-code.md` — **Substituído** pelo ADR-0009
  - `0009-pasta-unica-de-tooling-de-ia.md` — `.agents/` é a única pasta de tooling de IA; o binding é feito na máquina
  - `0010-system-design-canonico.md` — o conjunto de system design canônico e o contrato de extensão
  - `0011-idempotencia-de-escrita.md` — a chave `Idempotency-Key`: o retry de escrita volta a ser seguro
  - `0012-orcamento-de-tempo-no-banco.md` — o `statement_timeout` de 8 s no papel de runtime
  - `0013-segundo-cerebro-no-vault-do-obsidian.md` — o vault do Obsidian (segundo cérebro) fica na máquina, fora do repo; o repo é dono do fato, o vault é dono do rascunho
  - `0014-email-transacional.md` — o email sai por uma outbox no Postgres (gravada na mesma transação da mutação) e uma fila no Redis que carrega só o identificador
  - `0015-toda-pessoa-em-empresa-com-perfil.md` — toda pessoa pertence a uma empresa e tem perfil nela; o admin do sistema é gerente da empresa que administra o sistema

O `GLOSSARY.md` **existe** ([`../../GLOSSARY.md`](../../GLOSSARY.md)). Ele cresce
**lazy**: um termo entra quando é de fato resolvido. **Se um termo que o repo usa
não estiver lá, anote a lacuna** — a ausência de um termo é lacuna nomeada, não
motivo para inventar sinônimo.

## Layout: single-context

Um domínio só (auth, perfis, tenancy, feature flags, auditoria), apesar do
`pnpm-workspace.yaml` — os membros do workspace são `apps/api`, `apps/web`, `packages/*`
(`eslint-config`, `shared-types`, `tsconfig`) e `tooling/scripts` (os gates de CI). Tudo
isso é config compartilhada e ferramenta, não contexto de domínio separado.

```text
/
├── GLOSSARY.md          ← glossário (existe; cresce lazy)
├── docs/adr/            ← decisões do sistema
├── apps/{api,web}/      ← o produto
├── packages/*           ← config compartilhada
└── tooling/scripts/     ← gates de CI
```

Se um dia `apps/api` e `apps/web` divergirem em vocabulário de domínio, a evolução é
`GLOSSARY-MAP.md` na raiz apontando para um `GLOSSARY.md` por contexto.

## Use o vocabulário do glossário

Quando a saída nomear um conceito de domínio (título de issue, proposta de refactor,
hipótese, nome de teste), use o termo como definido em `GLOSSARY.md`. Não derive sinônimos.

Se o conceito não estiver no glossário, isso é sinal de duas coisas: ou é linguagem que o
projeto não usa (reconsidere), ou é uma lacuna real (anote para `domain-modeling`).

Este repo já tem vocabulário próprio antes do glossário existir: os ADRs acima, a
convenção de módulos em `.agents/specs/conventions/estrutura-e-versionamento.md`, e os
rótulos `severity:` / `type:` de [`issue-tracker.md`](./issue-tracker.md). Na dúvida,
o termo do repo ganha do termo genérico.

## Conflito com ADR

Se a saída contradisser um ADR existente, diga isso na cara em vez de sobrescrever em
silêncio:

> _Contradiz o ADR-0001 (boundary DDD/Hexagonal), mas vale reabrir porque…_

Os ADRs acima marcados como vigentes são decisões vigentes: violá-las é erro
de review, não preferência. O ADR-0008 está **Substituído** pelo ADR-0009 e
não está vigente — quem precisar do que ele decidia lê o 0009.
