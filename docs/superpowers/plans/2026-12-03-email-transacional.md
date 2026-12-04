---
name: plano-email-transacional
description: "Plano para a aplicação enviar email ao usuário nas situações escolhidas — conta criada/atualizada/excluída/restaurada, perfil, login em dispositivo novo, conta bloqueada, recuperação de senha e convite — por SMTP (nodemailer) com fila BullMQ+Redis e retry, gravando a outbox na MESMA transação da mutação. Medido em 2026-12-03: o repo não tinha módulo de mail, não tinha Redis, e os 7 eventos de domínio não tinham consumidor na camada application (ED5 em exceção declarada)."
version: 1.0.0
updated: 2026-12-03
status: em-execucao
state_snapshot: .agents/runs/state-snapshot-20261203T160423Z.md
specialist_routing: .agents/runs/20261203T160423Z-specialist-1.yaml
---

# Plano — email transacional

> **Demanda:** *"quero que a aplicação envie email em determinadas situações para
> se comunicar com o usuario"*.
>
> **Uma frase:** *o app passa a falar com a pessoa por email nos gatilhos que ela
> escolheu, sem perder o envio no meio de um crash e sem vazar segredo no
> evento.*

## 1. O ESTADO MEDIDO (AS-IS)

Snapshot: [`.agents/runs/state-snapshot-20261203T160423Z.md`](../../../.agents/runs/state-snapshot-20261203T160423Z.md)
· Roteamento: [`.agents/runs/20261203T160423Z-specialist-1.yaml`](../../../.agents/runs/20261203T160423Z-specialist-1.yaml)
(7 specialists, 26 steps, `gap_detected: false`).

| fato | valor | onde |
|------|-------|-------|
| módulo de mail | **não existe** — zero porta, zero SMTP, zero template | `apps/api/src/modules/` |
| dependências de email | **nenhuma** (`nodemailer`, `bullmq`, `ioredis` ausentes) | `apps/api/package.json` |
| Redis | **não existe** no compose (só postgres, api, web, otel, tempo, prometheus, grafana) | `docker-compose.yml` |
| Mailpit | **não existe** | `docker-compose.dev.yml` |
| eventos de domínio | 7 (`users.user.*`, `profiles.profile.*`) | `apps/api/src/modules/*/domain/events/` |
| consumidor dos eventos | **0** — ED5 em exceção declarada para os 7 | `.tooling/scripts/ci/excecoes-event-driven.json` |
| atomicidade | **ED6 aberta** — o caminho de tenancy grava auditoria FORA da transação (`TODO(#184)`) | `apps/api/src/modules/users/application/user-use-cases.ts` |
| reset de senha / convite por email | **não existem** | `apps/api/src/modules/auth/` · `apps/api/src/modules/tenancy/` |
| tokens do design system | 15 valores literais no `@theme` | `apps/web/app/globals.css` |
| cobertura agregada (baseline) | api **87,02%** · web **97,7%** | `pnpm test:coverage` |
| preflight | **verde** (exit 0) | `pnpm ci:preflight` |

Gaps: **G-001** sem mail · **G-002** sem Redis · **G-003** ED5 nos 7 eventos ·
**G-004** ED6/ED8 · **G-005** sem reset nem convite · **G-006** API fora do ar
(informativo). Nenhum blocker → `proceed: true`.

## 2. A DECISÃO

### 2.1 As escolhas do usuário (produto)

| pergunta | resposta | consequência no plano |
|----------|----------|------------------------|
| gatilhos | conta (4 eventos), auth, recuperação de senha, convite | 11 templates (T6) |
| transporte | SMTP via **nodemailer**, Mailpit no dev | T7 (adapter) + T2 (Mailpit) |
| entrega | **fila com retry** (BullMQ + Redis) | T8 (fila) + T2 (Redis) |
| conteúdo | HTML com o **design system** | T6 (tokens em valor inline) |
| destinatário do evento de **perfil** | **o gerente da empresa**; perfil global não notifica | T5 (v2 + `tenantId`) + T13 (ADR) |
| "login em **dispositivo novo**" | **entra com device tracking** (user-agent persistido) | T3 (modelo) + T9 (eventos) |
| escopo | **os 26 steps agora** | 13 tasks, nesta ordem |

### 2.1.1 O que a implementação MEDIU e mudou do plano

O plano saiu do roteamento com três afirmações que o **código** não confirma.
Cada uma foi corrigida na execução, e a correção está registrada aqui — um
plano que não registra o que mudou é um plano que mente depois do primeiro
commit.

| afirmação do plano | o que o código mostra | decisão |
|--------------------|-----------------------|---------|
| "os 4 eventos de `users` já carregam nome+email no payload" | **não carregam** — `UserCreatedEvent` tem só `(aggregateId, version, occurredAt)` | os eventos viram **v2** carregando `email` e `nome`. Sem isso o email de "conta criada" não tem destinatário: no momento da criação, a mutação **ainda não gravou** a linha, e a leitura de dentro da transação não enxerga a própria escrita |
| "o publisher é **síncrono**" | o destinatário do email de perfil é o **gerente**, resolvido por uma **leitura** (a membership) | o publisher é **assíncrono** (`Promise<PendingEmail[]>`), e o `await` acontece **dentro** da transação — a ED8 continua valendo. Um publisher síncrono teria duas saídas ruins: o e-mail de toda a gerência dentro do evento (o que ED7 existe para evitar), ou nenhum destinatário |
| "o `NOT NULL` do `token_hash` é da T3" | o `NOT NULL` quebraria o `POST /tenants/:id/invitations` (o produtor de hoje grava só o token em claro) | o passo 3 do backfill passa para a **T11**, junto com a troca do produtor. A coluna nasce nullable e o backfill preenche — os 2 primeiros passos da convenção `migracao-de-dados.md` |

E uma descoberta que mudou o desenho do dado: o runtime só podia **INSERIR**
na outbox, e isso deixava a policy de leitura como uma **guarda que nunca
dispara** — o `REVOKE` já barrava tudo, e a policy (que existe para separar
"a fila da minha empresa" da global) não era exercitada por ninguém. A
migration `20261203000006` dá o `SELECT` ao runtime, e a policy volta a ser a
garantia que promete.

### 2.2 O caminho do email — sem perder envio

O email **não** é enviado no meio da transação de negócio: ele é **gravado** na
mesma transação e **enviado** depois, por worker. Isso é o que fecha ED8 sem
regressar o PR #194 (a trilha de auditoria na mesma transação):

```
use case → publica evento → handler devolve PendingEmail[]
        → save() grava a linha de email_outbox NA MESMA transação da mutação
        → dispatcher (job de 5s) reclama a linha com FOR UPDATE SKIP LOCKED
        → enfileira { outboxId } (jobId = outboxId → idempotente)
        → worker carrega o payload, renderiza o template, chama o SMTP
        → marca enviado/falho; falha vira retry com backoff
```

Três decisões fecham a classe de defeito:

1. **O segredo não viaja no evento nem no job.** O evento carrega só
   `eventName`/`occurredAt`/`aggregateId`/`version` (ED7); o job carrega só
   `{ outboxId }`; o token cru vive no payload da outbox e morre na poda.
2. **`from` é fixo**, do ambiente — nunca do payload. Assunto sempre em linha
   única (CR/LF removido = sem header injection).
3. **A fila é uma só, global.** Quem decide o escopo do envio é o **produtor**
   (a linha da outbox), nunca o worker.

### 2.3 O escopo de empresa

`email_outbox.tenant_id` é **nullable** e tem RLS `no_escopo_atual(tenant_id, false)`:
`NULL` = email global (reset, login, bloqueio) — **invisível** para a sessão de
uma empresa (fail-closed); preenchido = email de empresa (convite). O dispatcher
lê com a **credencial de sistema**, que o predicado aceita.

### 2.4 O que NÃO entra

- **Notificação dentro do app** (badge, sino): o pedido é email.
- **Digest/agregação** de email: cada gatilho é um email.
- **A/B de assunto, marketing, unsubscribe footer além do descadastro**: só o
  que a convenção e a LGPD pedem.
- **Provider transacional (Resend/SendGrid/SES)**: a porta `MAIL_SENDER_PORT`
  permite depois sem tocar nos handlers.
- **`event-driven-auditor` como subagent**: existe em `.agents/agents/` mas não
  está registrado como `subagent_type`; o papel dele foi absorvido no T5 e no
  T7 (ED5/ED6/ED7/ED8 verificados pelos gates).

## 3. AS TAREFAS

Ordem por dependência. Cada task nasce com a spec (Red→Green) e é revisada por
**dois** reviewers em paralelo (spec + qualidade) antes de virar commit.

### T1 — dependências: nodemailer, bullmq, ioredis
**owner:** monorepo-specialist · **upstream:** UP-01
`apps/api/package.json` (+ lockfile). `nodemailer ^10.6.3` (traz os tipos),
`bullmq ^6.7.12`, `ioredis ^6.1.1` (**import nomeado `{ Redis }`** — default
import não compila em NodeNext).
**done_when:** `pnpm install --frozen-lockfile` passa; `pnpm ci:preflight`
(dependência/audit) verde; `turbo run build typecheck --filter=@projeto/api` verde.

### T2 — infra: Redis no compose base + Mailpit no overlay dev
**owner:** docker-specialist · **upstream:** UP-23, UP-24, UP-25
`docker-compose.yml` (redis:7.4-alpine pinado por digest, `--appendonly yes`,
`--maxmemory-policy noeviction` — BullMQ exige os dois, senão o job confirmado
some no restart; read_only, cap_drop ALL, `no-new-privileges`, volume
`redis_data`, `expose 6379` sem porta no host, healthcheck `redis-cli ping`,
limites de recurso) · `docker-compose.dev.yml` (mailpit, tmpfs em `/data` com
uid 65534, portas `127.0.0.1:1025` e `127.0.0.1:8025`, env do api com
`REDIS_URL`, `SMTP_HOST=mailpit`, `SMTP_PORT=1025`, `SMTP_USER=''`,
`SMTP_PASSWORD=''` — Mailpit não suporta AUTH) · `.env.production.example`
(+6 chaves: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
`SMTP_PASSWORD`, `REDIS_URL`) e `apps/api/.env.example`.
**done_when:** `docker compose config -q` nos dois arquivos; `redis` e `mailpit`
`healthy`; `redis-cli config get appendonly` = `yes`; a contagem de chaves do
`.env.production.example` (17 → 23) atualizada nos docs que a citam.
⚠️ **medido nesta máquina:** `127.0.0.1:1025` e `:8025` já estão ocupadas por
`pedi_ai_mailpit` — subir o compose falha até escolher outra porta.

### T3 — dados: outbox, token de reset, device tracking
**owner:** prisma-db-specialist + multi-tenant-specialist · **upstream:** UP-02, UP-03, UP-04
`EmailOutbox` (template, destinatário, referência, payload Json, criadoEm,
despachadoEm, enviadoEm, falhouEm, erro; CHECK de exclusividade ≤1 non-null;
índices `(despachadoEm, criadoEm)` e `(destinatário, criadoEm)`; `tenantId`
nullable) · `PasswordResetToken` (userId FK CASCADE, `tokenHash` unique sha256,
expiraEm, usadoEm — sem RLS: o escopo é a conta) · `UserDevice` (userId,
`deviceHash` do user-agent, último uso — é o que dá base ao "dispositivo novo")
· migrations: outbox (com `REVOKE ALL FROM app_runtime`, `GRANT INSERT`),
reset tokens, e o **convite em 3 passos** (add nullable → backfill sha256
idempotente → `NOT NULL`).
**done_when:** `prisma validate` + `db:generate` + `prisma migrate status` sem
drift; `migrate diff` vazio; o backfill roda 2× com a mesma contagem; a spec de
RLS prova que a sessão de empresa **não** lê a linha global nem a de outra
empresa.

### T4 — o núcleo: publisher, `PendingEmail` e as portas do BC mail
**owner:** nestjs-specialist · **upstream:** UP-05, UP-06
`shared/domain/pending-email.ts` (`{ id, template, destinatario: {email, nome},
payload, criadoEm }` — o tipo que viaja no `save()` e o que mantém
`users/application` longe de `mail`) · `shared/domain/event-publisher.port.ts` ·
`shared/application/event-registry.ts` (registro por `eventName`, preenchido em
runtime — `shared` não importa `mail`) ·
`shared/infrastructure/events/in-memory-event-publisher.ts` ·
`modules/mail/domain/ports/*` (4 portas: sender, queue, destinatário, outbox) ·
`modules/mail/mail.module.ts`.
**done_when:** publisher síncrono entrega o evento e devolve o que o handler
produziu; `ddd-hexagonal-validation` Passo 2 verde (domain sem `@nestjs`/`@prisma`);
lint + typecheck.

### T5 — handlers + outbox na mesma transação (fecha ED5 e ED8)
**owner:** nestjs-specialist · **upstream:** UP-07, UP-08, UP-11
7 handlers em `modules/mail/application/handlers/` (um por evento, cada um
**importando a classe do evento** — é isso que o gate `check-event-driven`
mede) · os 3 eventos de `profiles` viram **v2** com `tenantId` (o dono do perfil
é o destinatário) · `save()` passa a aceitar `PendingEmail[]` e o repositório
grava as linhas de `email_outbox` **na mesma transação** da mutação (o padrão
já resolvido no repo: a aplicação entrega o histórico, o repositório grava
dentro do tx) · o use case publica os eventos em vez de interpretar `eventName`
por `endsWith` · **remover as 7 entradas ED5** de `excecoes-event-driven.json`
(exceção que parou de valer é erro, não aviso).
**done_when:** `check-event-driven` verde (ED5 fechado, ED7 verde);
`invariantes-da-conta-no-banco.integration.spec.ts` prova ED8 (email de mutação
que falha **não** deixa linha na outbox); `test:integration` verde.

### T6 — conteúdo: tokens, casca e os 11 templates
**owner:** ux-design-specialist · **upstream:** UP-15, UP-16, UP-17
`modules/mail/infrastructure/design/tokens.ts` (os 15 valores literais de
`apps/web/app/globals.css`, **cada linha com o token de origem ao lado** — a
fonte única é o `@theme`) · `layout.ts` (cascas única: `lang="pt-BR"`, charset,
viewport, preheader, wordmark em **texto** (`apps/web/public` está vazio — não há
logo), card 600px, slots título/corpo/CTA/fallback, rodapé legal com descadastro,
layout em `<table>` para Word/Outlook, botão como `<a>` real) · `templates.ts`
(11 templates: assunto, preheader, h1, corpo, CTA rótulo+destino, microcopy
pt-BR, parte `text/plain`) · gate novo `check-estilizacao-email.ts` comparando
`tokens.ts` com o `@theme` **reusando `lerTokens` de
`tooling/scripts/contraste-token.ts`** (dono da leitura — não reimplementar
regex).
**done_when:** a spec fixa o HTML de cada template e o valor inline do token; o
gate novo é vermelho quando um token diverge e verde no repo real; `pnpm estilo:contraste`
sem par novo (os 17 medidos cobrem); estado comunicado **por texto**, nunca só
por cor; CTA tem fallback em texto puro no mesmo destino.

### T7 — transporte: SMTP sem header injection e sem segredo
**owner:** nestjs-specialist + security-auditor · **upstream:** UP-14, UP-20
`infrastructure/smtp/nodemailer-mail-sender.ts` (lê `SMTP_*` do ambiente,
`from` **fixo**, `replyTo` fixo, assunto em linha única, escape de entidade em
todo dado do usuário) · `domain/texto-de-email.ts` (helper único que remove
CR/LF/controles de todo valor interpolado) ·
`application/enviar-email.handler.ts`.
**done_when:** a spec de segurança prova que assunto com CRLF não injeta header,
que `from` vem do ambiente e que o token não aparece em log/`snapshot`/resposta
— `check-event-driven` ED7 verde.

### T8 — fila: BullMQ, dispatcher e worker
**owner:** nestjs-specialist · **upstream:** UP-13
`infrastructure/queue/bullmq-mail-queue.ts` ·
`infrastructure/worker/mail-dispatcher.worker.ts` (job repetível de 5s, reclama
linhas com `FOR UPDATE SKIP LOCKED`, enfileira `{ outboxId }`, `jobId = outboxId`) ·
`infrastructure/worker/mail-send.worker.ts` (carrega o payload no Postgres,
renderiza, chama o SMTP, marca enviado/falho) · `src/worker.ts` (entrypoint
standalone `NestFactory.createApplicationContext`) · recuperação de claim
órfão (linha despachada há mais de X sem enviado/falhou → reenfileirar).
**done_when:** spec de integração contra o Redis do compose provando que o
`jobId` repetido **não** envia duas vezes; `typecheck` + `test:unit` verdes.

### T9 — auth: device tracking e os 2 eventos
**owner:** nestjs-specialist + security-auditor · **upstream:** UP-09
`modules/auth/domain/events/login-em-dispositivo-novo.event.ts` e
`conta-bloqueada.event.ts` (auth hoje **não** emite evento — ED3 exige emissão
no domínio) · gravar o `deviceHash` do user-agent no login e comparar com o
dispositivo conhecido → "novo" é um **dado**, não uma heurística · o evento de
conta bloqueada sai do `LoginLockoutPort`, que já tem o estado.
**done_when:** `check-event-driven` verde (ED3/ED5/ED7); o primeiro login conta
como novo e o segundo no mesmo device **não**; o bloqueio emite uma vez.

### T10 — recuperação de senha + limite de envio
**owner:** security-auditor · **upstream:** UP-18, UP-21
`modules/auth/domain/ports/password-reset-token.port.ts` + endpoints:
token cru de 256 bits (`crypto.randomBytes`) guardado como sha256 hex
(sha256 de token de alta entropia dispensa argon2), validade **15 min**,
consumo **único e atômico** (`updateMany where usadoEm IS NULL → count === 1`,
o mesmo padrão do refresh token), reset **invalida todos os refresh tokens** da
conta · `forgot-password` responde **sempre 202 com corpo idêntico** (não
distingue "existe" de "não existe") · limite de envio em **duas** dimensões
(por IP+destinatário na borda HTTP, e por destinuário **também no worker** — o
gatilho "usuário criado" não passa por endpoint público).
**done_when:** a spec prova que a resposta do forgot-password é idêntica com e
sem conta; token inválido/expirado/usado dá a **mesma** mensagem; o reset
invalida os refresh tokens; o estourar do limite não muda a resposta do
forgot-password.

### T11 — convite: o token sai pelo email, não pela resposta HTTP
**owner:** security-auditor + nestjs-specialist · **upstream:** UP-10, UP-19
O produtor **deixa de devolver o token** no 201 de `POST /tenants/:id/invitations`
(o corpo passa a ser `{ expiresAt }`); o aceite passa a comparar por **hash**
(`buscarConvitePorHash(sha256(token))`); o `updateMany` do consumo filtra
`{ id, tokenHash, acceptedAt: null }` — a reemissão continua trocando a linha e
invalidando o token velho (precedente #135) · TTL 7 dias → **24 h** ·
`PendingEmail` no `TenantOnboardingPort`, com a linha de outbox gravada **na
mesma transação** que grava `invitation` + membership.
**done_when:** a spec de aceite por hash passa; `openapi.json` regenerado e
`check-openapi-contract` verde; `docs/api/tenancy.md` atualizado.

### T12 — isolamento: o que o corpo pode conter
**owner:** multi-tenant-specialist · **upstream:** UP-22
Spec **negativa** nos dois sentidos (2 empresas, 2 pessoas): o email do convite
da ACME não contém nome/slug da GLOBEX; o email global de reset não contém
nome de empresa nenhuma; o job da GLOBEX não monta corpo com dado da ACME ·
regra escrita do que o corpo pode conter por escopo (email de mutação de
usuário = escopo global, corpo **neutro**, nunca a lista de empresas do
destinatário; email de membership nomeia **só** a empresa da membership).
**done_when:** `test:e2e` verde; `check-tenant-scope-source` verde. A spec é de
API — não entra no Inventário de Fluxos (que é de telas de `apps/web`) e não
leva cabeçalho `// FLUXO:`.

### T13 — doc e ADR
**owner:** documentation-specialist · **upstream:** UP-12, UP-26
`docs/api/mail.md` (doc canônico do BC — todo diretório em
`apps/api/src/modules/` exige um) · `docs/adr/0014-email-transacional.md` (o
consumo assíncrono outbox+broker, exigido por `docs/system-design/extensao.md`;
e a decisão do **destinatário do evento de perfil**) · `docs/api/auth.md`
(reset) · `docs/api/tenancy.md` (o token sai da resposta) ·
`docs/system-design/{seguranca,dados,extensao}.md` · `docs/STACK.md` (hoje diz
"Sem Redis" e "Filas / Cache: não existem" — corrigir) · `docs/como-rodar.md` ·
`docs/runbooks/{docker,deploy-vps}.md` (tabela de env, nova contagem de
chaves, receita do redis no Ambiente 1).
**done_when:** `pnpm ci:preflight` verde (check-doc-coverage, check-doc-refs,
check-doc-claims, check-doc-size, check-runbook-drift); `docs/system-design/dados.md`
com a contagem de models (12 → 14) e o fluxo evento→auditoria.

## 4. OS GATES

| fase | gate | o que cobre |
|------|------|-------------|
| pre-commit | `pnpm ci:local` | lint, typecheck, unit, coverage, integration, e2e, tooling |
| dados | `prisma migrate status` + `migrate diff` vazio | sem drift |
| eventos | `check-event-driven` | ED1–ED7; **as 7 exceções ED5 saem** |
| isolamento | `check-tenant-scope-source` + spec negativa | o corpo não cruza empresa |
| estilo | `check-estilizacao-email` (novo) | token do email = token do `@theme` |
| doc | `check-doc-coverage` · `check-doc-refs` · `check-doc-claims` · `check-runbook-drift` | doc que mente é defeito |
| cobertura | agregada ≥ **80%** (baseline 87,02%) | o módulo novo nasce coberto |

**Revisão por task:** dois reviewers em paralelo (spec + qualidade), o reviewer
**diferente** do implementer; corrigir até aprovar antes do commit (TDD +
`tdd-enforcer`).

## 5. O RISCO QUE O PLANO NÃO TIRA

O payload da outbox guarda o **token cru em claro** até a poda. O hash no
`password_reset_tokens` evita o vazamento no banco de senhas, mas a outbox
reintroduz a leitura em claro — se a retenção (poda) não for implementada, o
vazamento volta por outra porta. **T3 cria a coluna; a poda é tarefa do
follow-up** e fica registrada como pendência com dono no
`ci-defense-in-depth-pendencias.md`.

## 6. O DIÁRIO DA EXECUÇÃO

| task | estado | commit | o que a revisão mediu |
|------|--------|--------|------------------------|
| T1 deps | ✅ | `9e30bafb` | `bullmq` disparou o gatilho do AsyncAPI (item 10 do kit): a não-aplicabilidade deixou de valer |
| T2 compose | ✅ | `b56fb6de` | `redis-cli ping` sai 0 durante o `loading` (probe cego); `--maxmemory` faltava (OOM-kill em vez de recusa); o overlay sozinho era inválido; as imagens novas não tinham digest coberto por spec |
| T3 dados | ✅ | `8a212751` | o runtime só podia INSERIR na outbox → a policy de leitura era uma guarda que nunca dispara; `prisma-audit` mede os campos de auditoria nas 30 linhas após o `model` → os comentários longos têm que ficar acima do model |
| T4 núcleo | ✅ | `9c4d5d38` | `PendingEmail` sem `tenantId`/`reference` (o convite cairia em NULL); transação opcional nos ports (permitia a quebra que o port existe pra fechar); variância do handler; `MensagemDeEmail` redeclarava a forma do destinatário; `SMTP_FROM` não existia |
| T5a eventos + handlers | ✅ | `2eb2f7d8` | fecha ED5 (7 exceções saíram do registro) |
| T5b outbox na mesma tx | ✅ | `2eb2f7d8` | a spec de ED8 tem dente: gravando o email DEPOIS do commit, ela cai (`expected 1 to be 0`) |
| T6 templates | ✅ | `a98f4be8` | tokens do `@theme` como valor inline + gate novo (5 mutações caem) |
| T7 SMTP | ✅ | `17c78c2e` | ED7, `from` fixo, assunto sem CRLF |
| T8 fila | ✅ | `e23334f8` + `85b019f8` | o E2E pegou 2 defeitos que nenhum unit test pegaria (ver §7) |
| T9 device tracking | ✅ | `62be007e` | o user-agent é falsificável — o registro mede "o cliente mudou de user-agent", e isso está escrito no código |
| T10 reset + limite | ✅ | `62be007e` | resposta 202 idêntica, consumo único, e a recusa do limite é SILENCIOSA (um 429 seria oráculo de existência) |
| T11 convite por hash | ✅ | `77dd6bbb` | o token sai da resposta HTTP + o `SET NOT NULL` do hash; o e2e lê o token do email (a outbox), e não da resposta |
| T12 isolamento | ✅ | (este commit) | a spec pegou um BUG REAL: o email do convite não estava sendo gravado na outbox (o patch da T11 não encaixou) |
| T13 doc + ADR | ✅ | `a3c7f7ad` · `c486e7af` · `57754e74` | `docs/api/mail.md`, ADR 0014, o modelo de ameaça, o contrato de extensão, e 4 docs divididos por causa do teto de 300 linhas |

⚠️ **Os dois reviewers da T2 caíram por 429** (limite do plano de tokens, não
do subagente) e foram retomados por `SendMessage`. O 429 é do **plano da
conta**: se ele repetir, a revisão por subagente não fecha e a alternativa é
revisar na thread principal — o que **não** é o mesmo que revisar por
subagente, e fica registrado como assim.

## 7. O QUE O TESTE DE PONTA A PONTA PEGOU

O núcleo foi verificado de verdade — app → outbox → fila → worker → Mailpit
(Redis e Mailpit de verdade, container local). E ele pegou **dois defeitos que
nenhum unit test pegaria**, porque nenhum unit test atravessa a fila de
verdade:

| defeito | sintoma | por que só o E2E pegaria |
|----------|---------|--------------------------|
| a RLS aplicava a policy de cada verbo, e a tabela tinha só a de leitura | o `SELECT ... FOR UPDATE SKIP LOCKED` do dispatcher devolvia **zero** linhas (a mesma query sem o `FOR UPDATE` devolvia 1) | o `FOR UPDATE` com RLS aplica a policy de UPDATE — e sem policy, o travamento não trava nada. Pior: o `updateMany`/`deleteMany` do worker afetaria zero linhas **sem dar erro** |
| a porta da fila estava ligada na `Queue` crua do BullMQ, e não no adapter | `this.fila.enfileirar is not a function` | o unit test do adapter usa um dublê; o caminho que falha é o do grafo de DI |

As duas correções vieram com a **spec que fecha a classe** (3 testes de
integração que medem a claim, a marcação e a poda do worker — e que caem sem
as policies) e com o wiring do token.

⚠️ **A lição que fica**: a fila é infraestrutura que só existe montada. Um
teste que a atravessa com dublês mede o dublê. O caminho de verdade — o
Redis, o worker, o SMTP — é o que fecha a classe, e ele é barato de rodar
(ao lado, em container local).

## 8. O QUE FICOU PARA DEPOIS

Nomeado, com dono — porque pendência sem dono é dívida silenciosa:

| Pendência | O que é | Onde |
|-----------|---------|------|
| A tela `/recuperar-senha/[token]` | o link do email de recuperação aponta para uma rota que o `apps/web` não tem. A API está inteira e testada | `docs/api/mail.md` §9 |
| A poda das linhas que falharam | as linhas com `failed_at` podem carregar o token cru do reset; o worker apaga as que **enviaram**, e as que falharam ficam | `ci-defense-in-depth-pendencias.md` |
| O `DROP` da coluna `invitations.token` | a coluna em claro não é mais escrita (o hash é), mas as linhas antigas ainda têm o token | a T11 do plano |
| A rota `/descadastro` | o rodapé legal do email aponta para ela, e ela não existe | `docs/api/mail.md` §9 |
| A tela que mostra o convite emitido | o produtor (`POST /tenants/:id/invitations`) parou de devolver o token — e quem mostrava o link na tela precisa mostrar o **email** | — |
