# ADR-0014: O email transacional sai por uma outbox no Postgres e uma fila no Redis

- **Status:** Aceito
- **Data:** 2026-12-03
- **Decisores:** Equipe de arquitetura + agents especialistas
- **Specs relacionadas:** [ADR-0007](./0007-refresh-token-revogavel.md) · [ADR-0010](./0010-system-design-canonico.md) · [ADR-0013](./0013-segundo-cerebro-no-vault-do-obsidian.md)
- **ADR anterior:** [0013-segundo-cerebro-no-vault-do-obsidian.md](./0013-segundo-cerebro-no-vault-do-obsidian.md)
- **Plano:** [`docs/superpowers/plans/2026-12-03-email-transacional.md`](../superpowers/plans/2026-12-03-email-transacional.md)

## Contexto

A aplicação precisa **avisar a pessoa** em situações que a pessoa
disparou: a conta foi criada, o perfil da empresa mudou, o login saiu de um
dispositivo que ela não reconhece, a conta foi bloqueada, ela esqueceu a senha,
a empresa convidou alguém.

O repositório **não tinha** nenhuma capacidade de email: nenhum módulo de
mail, nenhuma dependência de SMTP, nenhum Redis, nenhuma fila. E a regra que
o repo já tinha — **ED8**, a mutação e o registro do efeito colateral são a
**mesma transação** — foi posta de pé pelo PR #194 para a trilha de
auditoria, e não podia ser regredida.

Três desenho foram possíveis, e a escolha foi medida em vez de presumida:

| desenho | o que ele faz | o que acontece no crash |
|----------|---------------|--------------------------|
| **A. enviar dentro da transação** | o SMTP é chamado antes do commit | o email sai de uma mutação que **nunca existiu**; e o SMTP (rede, lento) segura a transação aberta |
| **B. a fila é a fonte da verdade** | o evento vai para o Redis, o worker monta o email | o evento publicado e a mutação commitada **não são a mesma coisa** — e a garantia do PR #194 se perde |
| **C. a outbox é a fonte, a fila é o transporte** | a linha é gravada **na mesma transação** da mutação; a fila só **carrega o id** | a linha está no Postgres, e o worker a reencontra — o email não se perde |

A escolha é **C**.

## Decisão

### 1. A outbox vive no Postgres, e a fila carrega só o identificador

A linha de `email_outbox` é gravada **na mesma transação** da mutação que a
produziu — é a ED8, honrada. E o job da fila (`BullMQ` sobre `Redis`) leva
**só** o `outboxId`: o conteúdo (destinatário, template, payload) é carregado
do Postgres no momento do envio.

A consequência é dupla, e as duas importam:

- **O segredo não passa pelo broker.** O token do reset de senha mora no
  `payload` da linha, e o job não o carrega — ele carrega o `id`.
- **O envio é idempotente.** O `jobId` do BullMQ **é** o `outboxId`: a
  mesma linha não vira dois emails, e um job reexecutado que acha a linha
  ausente (já podada) não envia nada.

### 2. O worker é um processo separado, com a credencial de sistema

O worker precisa da **credencial de sistema** — a única que enxerga a linha
**global** da outbox (o `tenant_id` NULL é o email de recuperação de senha, de
login e de bloqueio). A RLS da outbox é fail-closed: a sessão de uma empresa
não lê a linha global, e a sessão de runtime também não.

Daí a decisão de **processo separado** (`src/worker.ts`, serviço `worker` do
compose): a API continua com a credencial de runtime, e o worker — que é
`createApplicationContext`, sem HTTP — é o que enxerga o global.

### 3. O remetente é fixo, e o assunto é uma linha

O `from` vem do ambiente (`SMTP_FROM`), nunca do payload: um `from` que o
dado pudesse escolher seria um remetente falsificável. E o assunto passa por
um saneador que remove CR/LF — um `\r\n` no assunto é um **header injection**
(o SMTP leria a segunda linha como outro header).

### 4. O destinatário dos eventos que não são de uma pessoa

A maior parte dos gatilhos é sobre a **pessoa**: a conta é global (D4), e o
email vai para ela. Mas o evento de **perfil** é sobre o **conjunto de
permissões** da empresa — e um conjunto de permissões não recebe email.

A decisão: o email de perfil vai para o **gerente da empresa** (o papel
`'gerente'` da `tenant_memberships`), e o **perfil global não notifica** (não
há empresa, e portanto não há gerente). O evento v2 do perfil carrega o
`tenantId` — e é ele que diz de qual empresa é o perfil.

### 5. O escopo do email é o da mutação

A linha global (`tenant_id` NULL) é invisível para a sessão de uma empresa, e
a sessão de uma empresa **não pode gravar** uma linha global (a policy de
inserção é fail-closed também). Por isso o escopo do email é o **escopo da
mutação** — e não uma escolha do handler. Sem essa regra, criar uma conta
*dentro* de uma empresa falharia no `INSERT` da outbox, e a mutação inteira
cairia por causa de um email.

## Consequências

**Boas:**

- O email não se perde no crash: a linha está no Postgres, e o worker a
  reencontra.
- A mutação e o email são a mesma coisa (ED8), e a spec de integração prova
  isso **com mutação**: gravando o email depois do commit, ela cai.
- O segredo não sai do Postgres para o broker.
- O envio é idempotente por construção (`jobId = outboxId`).

**Ruins:**

- **A poda do segredo é uma tarefa à parte.** O `payload` da linha carrega o
  token cru do reset; o worker apaga a linha depois do envio (o token morre
  com o email), mas as linhas que **falharam** ficam — e é a retenção delas
  que está registrada como pendência com dono.
- **O Redis entra na stack** (fila, `AOF` e `noeviction` obrigatórios), e
  ele **não tem `requirepass`** — a fronteira de confiança é a máquina. A
  decisão está registrada no registro de pendências do repo.
- **Um segundo processo para operar.** O compose ganhou o serviço `worker`,
  com o mesmo endurecimento dos outros (FS read-only, sem caps, `init: true`).
- **A RLS da outbox é a segunda linha**, e ela é fail-closed: quem não tem
  escopo não vê linha nenhuma — nem global.

**Medido no caminho** (o teste de ponta a ponta, contra Redis e Mailpit de
verdade, pegou o que nenhum unit test pegaria): a RLS aplicava a policy de
cada verbo, e a tabela tinha só a de leitura — o `SELECT ... FOR UPDATE
SKIP LOCKED` devolvia zero linhas, e o `updateMany`/`deleteMany` do worker
afetaria zero linhas **sem dar erro**. As policies de escrita entraram na
migration `20261203000007`, e três specs de integração agora medem o
comportamento do worker.

## Alternativas rejeitadas

- **Enviar dentro da transação** — segura a transação no SMTP e manda email
  de mutação que não existiu.
- **O Redis como fonte da verdade do email** — quebra a ED8 e põe o segredo
  no broker.
- **Um provedor transacional (Resend/SendGrid/SES) em vez de SMTP** — a
  porta `MAIL_SENDER_PORT` permite a troca sem tocar nos handlers, e o SMTP
  é o que não amarra o repo a um fornecedor. A troca fica como evolução, não
  como bloqueio.
- **O `from` escolhido pelo payload** — remetente falsificável.
- **Notificar o dono do perfil** — perfil é conjunto de permissões; o
  destinatário é o gerente da empresa (decisão 4).
