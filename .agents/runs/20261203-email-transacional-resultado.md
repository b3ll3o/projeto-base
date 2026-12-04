# Resultado — email transacional (PR #208)

> Retrospectiva da execução do plano
> [`docs/superpowers/plans/2026-12-03-email-transacional.md`](../../docs/superpowers/plans/2026-12-03-email-transacional.md).
> Data: 2026-12-03 · Branch: `feat/email-transacional` · PR: #208.

## O que foi entregue

13 tasks, 19 commits. A aplicação passou a enviar email em 11 gatilhos, com
SMTP + fila BullMQ/Redis, corpo HTML com os tokens do design system, e a
linha da outbox gravada **na mesma transação** da mutação (ED8).

## Os três aprendizados que sobrevivem

### 1. Fila é infraestrutura que só existe montada — e nenhum unit test a atravessa

O teste de ponta a ponta (Redis e Mailpit de verdade) pegou **dois**
defeitos que 1328 testes unitários não pegaram:

- a **RLS aplicava a policy de cada verbo**: `SELECT ... FOR UPDATE SKIP
  LOCKED` devolvia zero linhas (a mesma query sem o `FOR UPDATE` devolvia 1),
  e o `updateMany`/`deleteMany` do worker afetaria zero linhas **sem dar
  erro** — o worker marcaria o email como enviado sem ter enviado;
- a **porta da fila** estava ligada na `Queue` crua do BullMQ, e não no
  adapter (`this.fila.enfileirar is not a function`).

E a spec de isolamento (a última task) pegou um terceiro: **o email do
convite não estava sendo gravado** na outbox.

⚠️ **A lição**: um teste que usa dublê mede o dublê. O caminho de verdade —
o Redis, o worker, o SMTP — é o que fecha a classe, e ele é barato
(ao lado, em container local).

### 2. O `eventName` é derivado do CAMINHO, e a forma é `<bc>.<agregado>.<ação>.vN`

O gate `check-event-driven` deriva o nome esperado do caminho do arquivo — e
o `login-em-dispositivo-novo.event.ts` virou `auth.login.em-dispositivo-novo.v1`
(o agregado é o primeiro token do nome do arquivo, e a ação é o resto). O
que o roteiro do planner affirmou ("o prefixo vem do caminho") estava certo,
e a SUA leitura estava errada: eu escrevi `auth.login-em-dispositivo-novo.v1`
e o gate recusou.

⚠️ E todo evento de domínio carrega `version` — o número, não só o nome.

### 3. Um `useExisting` no token errado é um bug que só o boot real mostra

A porta (`MAIL_QUEUE_PORT`) estava ligada no token da `Queue` crua, e não no
adapter que implementa a porta. Nenhum typecheck reclama disso: o `Symbol` é
o mesmo dos dois lados.

## O que o plano affirmou e o código não confirmava

O roteiro (e o plano) diziam que "os 4 eventos de `users` já carregam nome+email
no payload". **Não carregavam** — e a razão é dura: no momento da criação, a
mutação ainda não gravou a linha, e a leitura de dentro da transação não
enxerga a própria escrita. Sem o destinatário no evento, o email de "conta
criada" (o mais óbvio de todos) não tem para quem ir.

⚠️ **A lição**: um plano que cita o estado do código precisa ser conferido
contra o código — e a conferência é barata (`git grep`).

## O que ficou para depois (com dono)

- a rota `/recuperar-senha/[token]` no `apps/web` (a API está inteira);
- a poda das linhas que falharam (que podem carregar o token cru);
- o `DROP` da coluna `invitations.token`;
- a rota `/descadastro` do rodapé legal;
- a tela que mostra o convite emitido (o produtor parou de devolver o token).

## O que o AGENTS.md mandou e funcionou

- **Duas fases de revisão por task** pegaram o que o implementador deixou:
  o `from` faltando no `MensagemDeEmail`, o `tenantId` ausente no
  `PendingEmail`, a transação opcional nos ports, e a variância do handler.
- **Dividir em vez de encurtar** (o teto de 300 linhas) forzou 4 divisões de
  doc — e nenhuma delas perdeu conteúdo.
- **A doc como parte do código** pagou: o `check-doc-coverage` acusou o BC de
  mail no primeiro preflight (e a exceção declarada tinha que sair quando o
  doc existiu).
