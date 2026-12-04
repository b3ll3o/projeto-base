# System design — os dados do email

> Arquivo **irmão** de [`docs/system-design/dados.md`](./dados.md) — o desenho
> canônico do modelo de dados. Ele existe porque o canônico passou do teto de
> 300 linhas (a convenção
> [`tamanho-e-revisao.md`](../../.agents/specs/conventions/tamanho-e-revisao.md)
> manda **dividir**, nunca encurtar).
>
> **Voltar ao desenho canônico:** [`docs/system-design/dados.md`](./dados.md) —
> o ERD completo, o escopo de empresa e a consistência moram lá.

## §1. As tabelas do email

Medido em 2026-12-04: `apps/api/prisma/schema.prisma` (17 models).

```mermaid
erDiagram
    USER ||--o{ PASSWORD_RESET_TOKEN : "resets"
    USER ||--o{ USER_DEVICE : "dispositivos"
    PASSWORD_RESET_TOKEN {
        uuid userId FK
        string tokenHash UK
        datetime expiresAt
        datetime usedAt
    }
    USER_DEVICE {
        uuid userId FK
        string deviceHash
        datetime lastSeenAt
    }
```

| Model | Por que existe | Consequência |
|---|---|---|
| `password_reset_tokens` | o SHA-256 do token de recuperação de senha | o token CRU **não fica aqui** — e o consumo é **único e atômico** (`updateMany` com `used_at IS NULL`, e `count === 1`) |
| `user_devices` | a base do gatilho "login em dispositivo novo" | guarda o SHA-256 do user-agent, **nunca o user-agent em claro** (é fingerprint de navegador) |
| `email_outbox` | a fila de email — o `tenant_id` é o **escopo**, não uma relação | apagar a empresa não pode apagar o email pendente de um global — por isso **não há FK** |
| `envios_por_destinatario` | o registro dos envios autorizados pelo limite por destinatário (revisão do PR #208) | a chave é `<fluxo>:<e-mail>`; a linha sai quando sai da janela, e a decisão e o registro são **atômicos** (o `pg_advisory_xact_lock` serializa a chave) |

## §2. O `email_outbox` e a RLS

⚠️ **A outbox é a ÚNICA tabela com `tenant_id` NULL que NÃO é global por
acaso**: o `NULL` significa "email global" (recuperação de senha, login em
dispositivo novo, conta bloqueada) — e a linha global é **invisível** para a
sessão de uma empresa (a RLS é fail-closed). ⚠️ A migration
`20261203000006` deu o `SELECT` ao papel de runtime, então a policy de
leitura `email_outbox_leitura` passou a poder disparar — mas **nenhum
caminho de produção lê a outbox com a credencial de runtime**: a aplicação
só **insere** (`grava-emails-na-outbox.ts`), e quem lê é o worker, com a
credencial de sistema. Quem exercita a policy é o spec
`email-outbox-rls.integration.spec.ts`.

```bash
grep -rh "ALTER TABLE .* ENABLE ROW LEVEL SECURITY" apps/api/prisma/migrations/*/migration.sql | awk '{print $3}' | sort -u | wc -l
# → 10
```

`authorizations`, `chaves_de_assinatura`, `email_outbox`, `invitations`,
`profiles`, `tenant_memberships`, `tenants`, `users`, `users_archive`,
`users_history`.

## §3. O desenho

A decisão (outbox + fila, o worker separado, o segredo fora do broker) está
no [ADR-0014](../adr/0014-email-transacional.md), e o doc canônico do BC é
[`docs/api/mail.md`](../api/mail.md).
