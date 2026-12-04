# API Reference — BC `mail`

> Documento de referência do **Bounded Context `mail`** — a capacidade de
> falar com a pessoa por email.
>
> ⚠️ **Este BC não tem endpoint HTTP.** Ele não é chamado por rota: ele é
> **acionado por evento de domínio** (o publicador de eventos entrega o
> evento ao handler, e o handler devolve o `PendingEmail[]`), e o **worker**
> é quem tira a linha da fila e chama o SMTP. Um cliente HTTP não conversa
> com este BC — e é por isso que não há seção de endpoints aqui.
>
> A decisão de desenho (outbox + fila, o worker separado, o destinatário do
> email de perfil) está no
> [ADR-0014](../adr/0014-email-transacional.md).

## §1. Visão geral

- **O que ele é**: o BC que transforma "a conta foi criada" em "o email
  saiu".
- **Quem o aciona**: (a) a camada de application de outro BC, publicando o
  evento de domínio; (b) o fluxo de recuperação de senha, enfileirando o
  email direto.
- **O que ele entrega**: uma linha em `email_outbox` — e nada mais. O
  **envio** é do worker, em outro processo.
- **Content-Type**: não se aplica (sem HTTP).
- **Erros**: a falha do envio é **do worker**, e ela vira **retry** do
  BullMQ (5 tentativas, backoff exponencial). A falha na gravação da linha é
  **da mutação** — e ela **derruba a mutação** (a ED8: ou os dois acontecem,
  ou nenhum).

## §2. O caminho do email

```text
mutação (cria a conta)
  └─ publica o evento de domínio
       └─ handler (BC de mail) devolve o PendingEmail[]
            └─ save() grava a linha da outbox NA MESMA transação  ← ED8
                 └─ dispatcher (5 s) reclama a linha (FOR UPDATE SKIP LOCKED)
                      └─ fila (BullMQ): o job leva SÓ o outboxId
                           └─ worker: carrega, renderiza, envia (SMTP)
                                └─ marca enviada e APAGA a linha (a poda)
```

⚠️ **A falha tem dois desfechos, e nenhum dos dois perde o email em
silêncio**: enquanto restam tentativas, o BullMQ retenta (a linha continua
`dispatched_at`, sem `sent_at` nem `failed_at`); quando as 5 tentativas
acabam, o worker marca a linha como **falhada** (`failed_at` + o motivo, e o
`payload` é zerado — o token morre mesmo sem a poda). Um claim que ficou
órfão (o worker morreu entre o claim e o envio) **volta para a fila** depois
de 5 minutos.

⚠️ **O segredo não sai do Postgres.** O evento não leva token (ED7) e o job
não leva payload — o worker carrega a linha no momento do envio.

## §3. Os gatilhos e o destinatário

| Evento | Template | Destinatário | Escopo da linha |
|--------|----------|--------------|-----------------|
| `users.user.created.v2` | `usuario-criado` | a pessoa (o `email` que o evento carrega) | o escopo da mutação |
| `users.user.updated.v2` | `usuario-atualizado` | a pessoa | o escopo da mutação |
| `users.user.deleted.v2` | `usuario-excluido` | a pessoa | o escopo da mutação |
| `users.user.restored.v2` | `usuario-restaurado` | a pessoa | o escopo da mutação |
| `profiles.profile.created.v2` | `perfil-criado` | o **gerente** da empresa | o escopo da mutação |
| `profiles.profile.updated.v2` | `perfil-atualizado` | o **gerente** da empresa | o escopo da mutação |
| `profiles.profile.deleted.v2` | `perfil-excluido` | o **gerente** da empresa | o escopo da mutação |
| `auth.login.em-dispositivo-novo.v1` | `login-em-dispositivo-novo` | a pessoa | global |
| `auth.conta.bloqueada.v1` | `conta-bloqueada` | a pessoa | global |
| — (sem evento) | `recuperacao-de-senha` | a pessoa que pediu | global |
| — (sem evento) | `convite` | a pessoa convidada | o da empresa |

⚠️ **Perfil global não notifica**: o evento de perfil carrega o `tenantId`, e
`null` significa "perfil do sistema" — que não tem empresa, e portanto não
tem gerente.

⚠️ **O escopo da linha é o da mutação**, e não uma escolha do handler: a
sessão de uma empresa não pode gravar uma linha global (a RLS é fail-closed
na escrita também).

## §4. As portas

| Porta | O que é | Quem implementa |
|-------|---------|-----------------|
| `MAIL_SENDER_PORT` | envia a mensagem pelo SMTP | `NodemailerMailSender` |
| `MAIL_QUEUE_PORT` | enfileira o envio | `BullMqMailQueue` |
| `DESTINATARIO_PORT` | resolve o gerente da empresa | `PrismaDestinatarioRepository` |
| `OUTBOX_DE_EMAIL_PORT` | grava, reclama, marca e apaga a linha | `PrismaOutboxDeEmailRepository` |

⚠️ **O job da fila leva SÓ o `outboxId`** — e é o `jobId` do BullMQ. É o que
torna o envio idempotente e o que tira o segredo do broker.

## §5. O conteúdo

- **Fonte dos valores**: `modules/mail/infrastructure/design/tokens.ts` — a
  cópia do `@theme` de `apps/web/app/globals.css`, com o nome do token de
  origem ao lado. O gate `check-estilizacao-email` compara os dois e
  **reprova** quando divergem.
- **A casca**: `layout.ts` — `lang="pt-BR"`, tabela (Word/Outlook), estilos
  **inline** (email não roda Tailwind), wordmark em texto (não há logo no
  `apps/web/public`), CTA como `<a>` real com fallback em texto puro no
  mesmo destino.
- **Os 11 templates**: `templates.ts` — assunto, preheader, h1, corpo, CTA,
  microcopy pt-BR e a parte `text/plain` do mesmo email.
- **O estado é comunicado por TEXTO**, e a cor acompanha a palavra (nunca só
  por cor).

## §6. As chaves de ambiente

| Chave | Para quê | Default |
|-------|----------|---------|
| `SMTP_HOST` | o servidor SMTP | `localhost` |
| `SMTP_PORT` | a porta do SMTP | `1025` |
| `SMTP_SECURE` | `true` = TLS direto (465); `false` = STARTTLS (587) — **com `NODE_ENV=production` o STARTTLS é obrigatório** (`requireTLS`): sem ele o TLS é oportunista, e quem controla a rede recebe a senha em claro | `false` |
| `SMTP_USER` / `SMTP_PASSWORD` | a autenticação — **vazios** no dev (o Mailpit não suporta AUTH) | vazio |
| `SMTP_FROM` | o **remetente** — fixo, nunca do payload | `nao-responda@localhost` |
| `REDIS_URL` | a fila do BullMQ | `redis://localhost:6379` |
| `APP_URL` | a URL base do app — de onde sai o CTA dos emails | `http://localhost:3000` |

⚠️ **`SMTP_FROM` e `APP_URL` em produção não podem ficar com o valor de
exemplo**: o primeiro manda email de um remetente que não é do projeto, e o
segundo faz o CTA apontar para `localhost`.

## §7. Onde roda

| Peça | Onde | Credencial |
|------|------|------------|
| a gravação da linha | no processo da **API**, dentro da transação da mutação | de runtime |
| o envio | no **worker** (`src/worker.ts`, serviço `worker` do compose) | de **sistema** |

⚠️ **O worker é um processo separado** porque ele precisa da credencial de
sistema — a única que enxerga a linha global da outbox (o email de recuperação
de senha). A API não tem (e não deve ter) esse acesso.

## §8. Os gates

| gate | o que mede |
|------|------------|
| `check-event-driven` | os handlers importam a **classe** do evento e a usam (ED5), e nenhum campo do evento carrega segredo (ED7) |
| `check-estilizacao-email` | os tokens do email batem com o `@theme` do app |
| `check-tenant-scope-source` | o escopo do email não vem da rota |
| `check-doc-coverage` | este arquivo é o doc canônico do BC |
| `pnpm ci:preflight` | o conjunto |

## §9. As pendências que este BC deixa

| Pendência | Onde ela está | O que falta |
|-----------|---------------|------------|
| A rota `/recuperar-senha/[token]` **não existe no `apps/web`** | o link do email de recuperação aponta para ela | a tela (formulário + Server Action). A API está inteira e testada — o que falta é a página |
| A **poda** das linhas que FALHARAM | — | as linhas com `failed_at` ficam como registro do que não saiu; o `payload` delas é **zerado** na marcação da falha (o token cru do reset não fica na tabela), e a poda da linha em si é a tarefa que fecha o furo |
| O `DROP` da coluna `invitations.token` | — | a coluna em claro não é mais escrita (o hash é), mas as linhas antigas ainda têm o token; o drop é de um PR posterior |
| A **rota `/descadastro`** do rodapé legal | o template usa `/descadastro` | o app não tem essa tela; o caminho é sobrescrevível |

## §10. O que NÃO está aqui

- **Endpoint HTTP** para enviar email — o BC é acionado por evento, e
  qualquer rota que mande email "sob demanda" seria um disparo sem rastro.
- **A retenção das linhas que falharam** — o worker apaga a linha depois do
  envio, e as que falharam ficam como registro (com o `payload` zerado).
- **A confirmação de entrega** (o "entregue" do provedor): o repo mede o
  **envio**, que é o que o SMTP garante.
- **A fila por empresa**: a fila é **global**, e o escopo é da linha.
