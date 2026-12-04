# API Reference — o convite por empresa

> Arquivo **irmão** de [`docs/api/tenancy.md`](./tenancy.md) — o contrato HTTP
> do BC `tenancy`. Ele existe porque o canônico passou do teto de 300 linhas
> (a convenção
> [`tamanho-e-revisao.md`](../../.agents/specs/conventions/tamanho-e-revisao.md)
> manda **dividir**, nunca encurtar).
>
> **Voltar ao contrato canônico:** [`docs/api/tenancy.md`](./tenancy.md) — as
> empresas, o inventário e o modelo de dados moram lá.

### 3.3 `POST /tenants/{id}/invitations` — convidar

Path `:id` é validado como **uuid** (Zod no boundary; um path malformado daria
`400`, não `500` do driver). Request:

```json
{ "email": "pessoa@example.com" }
```

Response `201`:

```json
{ "expiresAt": "2026-11-05T12:00:00.000Z" }
```

⚠️ (T11 — email transacional, 2026-12-03) **O token NÃO volta na
resposta** — ele sai pelo **email** (o template `convite`, com o link
`/convite/<token>`). A resposta é logada (access log, proxy, histórico do
browser), e um token ali é um segredo em três lugares que ninguém audita.

⚠️ A validade é de **24 horas** (`VALIDADE_CONVITE_MS`,
`tenancy.use-cases.ts`) — e caiu de 7 dias porque o prazo já não precisa
caber no intervalo entre "a tela mostra o link" e "a pessoa usa o link": o
link está no email, e o email chega.

⚠️ A linha do convite guarda o **SHA-256** do token (`token_hash`), e o
token em claro não é gravado. O aceite compara pelo hash, e os links
emitidos antes da mudança continuam valendo (o backfill preencheu o hash
deles).

⚠️ (revisão do PR #208) **O convite tem limite por destinatário** — 3 emails
por hora para o mesmo e-mail, o mesmo teto do reset de senha (o `@Throttle`
protege o IP, e não a caixa de quem recebe). Estourado, a rota responde
**`429`** e **nenhum convite é emitido** (a reemissão não renova o prazo).
O registro é a tabela `envios_por_destinatario` (durável e atômica com a
decisão), e o orçamento é **por fluxo**: `convite:<e-mail>` é separado de
`reset:<e-mail>`, para um reset disparado por um atacante não barrar o
convite legítimo de um gerente.

### 3.4 `POST /invitations/accept` — aceitar e entrar na empresa

Request:

```json
{ "token": "6f1a…(64 hex)" }
```

Response `201`:

```json
{ "aceito": true, "tenantId": "0190a8b6-…" }
```

⚠️ O `tenantId` volta porque é o que o web precisa para apontar a sessão
(cookie de empresa). Sem ele a conta entra na empresa e fica com **zero**
permissões na tela — membership sem escopo.

---

## Ver Também

- [`./tenancy.md`](./tenancy.md) — o contrato HTTP do BC `tenancy`.
- [`./mail.md`](./mail.md) — o BC de email (e o template do convite).
- [`../adr/0014-email-transacional.md`](../adr/0014-email-transacional.md) — o desenho do email.
