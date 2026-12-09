# API Reference — BC `auth`

> Documento de referência da API HTTP do **Bounded Context `auth`**.
> Contrato exportado para `apps/api/openapi.json` — artefato **derivado e
> versionado** (desde o #125); o gate `check-openapi-contract` compara a spec
> versionada com a gerada. Para regenerar: `pnpm --filter @projeto/api openapi:export`.
> ADR-0007 (o refresh token revogável): [`../adr/0007-refresh-token-revogavel.md`](../adr/0007-refresh-token-revogavel.md).
> Medido em 2026-12-03: os 6 endpoints deste BC conferem com
> `apps/api/openapi.json`. Contagem por
> `grep -hoE "@(Get|Post|Patch|Put|Delete)\(" apps/api/src/modules/auth/infrastructure/http/auth.controller.ts | wc -l`
> → `6`. O contrato inteiro tem 27 paths e 33 operações
> (`node -e "const d=require('./apps/api/openapi.json');console.log(Object.keys(d.paths).length)"` → `27`;
> `node -e "const d=require('./apps/api/openapi.json');console.log(Object.values(d.paths).flatMap(p=>Object.keys(p).filter(k=>['get','post','put','patch','delete'].includes(k))).length)"` → `33`),
> das quais 6 são de `auth` — as outras 27 são `users` (8), `tenancy` (6),
> `profiles` (10), `feature-flags` (2) e `health` (1).
>
> ⚠️ (T10 — email transacional, 2026-12-03) Os DOIS endpoints novos são da
> **recuperação de senha**, e o segredo (o token) sai pelo **email** — nunca
> pela resposta.

## §1. Visão geral

- **Base path**: `/api/v1/auth`
- **Auth**: `Authorization: Bearer <jwt>` **só** em `GET /auth/me` — o
  `@ApiBearerAuth()` é **por handler**. `login`, `refresh`, `logout`,
  `forgot-password` e `reset-password` são `@Public()` e não declaram
  `security` no contrato.
  ⚠️ O `logout` é `@Public()` porque o **refresh token é a credencial** do
  logout: quem apresenta o token é quem manda revogá-lo. Exigir o access
  token (que vive 15 min) derrubaria o logout de quem ficou logado mais de
  15 min sem usar a API — e o token de 7 dias continuaria válido. Ver o
  [ADR-0007](../adr/0007-refresh-token-revogavel.md).
- **Content-Type**: `application/json; charset=utf-8`
- **Erros**: RFC 7807 (Problem Details)
- **Guard**: `JwtAuthGuard` na **classe** do controller. `login`, `refresh`,
  `logout`, `forgot-password` e `reset-password` se libertam com `@Public()`,
  lido via `Reflector` antes de qualquer validação.

## §2. Endpoints

| # | Método | Path                    | Auth | Códigos principais            |
|---|--------|-------------------------|------|-------------------------------|
| 1 | `POST` | `/api/v1/auth/login`    | ❌   | `201`, `400`, `401`, `423`, `429` |
| 2 | `POST` | `/api/v1/auth/refresh`  | ❌   | `201`, `400`, `401`           |
| 3 | `POST` | `/api/v1/auth/logout`  | ❌   | `201`, `400`, `401`           |
| 4 | `GET`  | `/api/v1/auth/me`       | ✅   | `200`, `401`                  |
| 5 | `POST` | `/api/v1/auth/forgot-password` | ❌ | `202`, `400`, `429`    |
| 6 | `POST` | `/api/v1/auth/reset-password`  | ❌ | `200`, `400`           |

## §3. Payloads

### `POST /auth/login`

```json
{ "email": "pessoa@example.com", "senha": "uma senha qualquer" }
```

```json
{
  "accessToken": "eyJhbGciOi…",
  "refreshToken": "eyJhbGciOi…",
  "user": { "id": "0190a8b6-…", "nome": "Pessoa", "email": "pessoa@example.com" }
}
```

⚠️ **`senha` no login é `min(1)`, não a política de senha (8..72) — de
propósito.** A política responde "esse valor serve como senha"; o login
responde "essa senha abre ESTA conta". Quem tem senha de 4 caracteres e conta
criada antes da regra precisa conseguir entrar. Se o boundary recusasse senha
curta com 400, e-mail inexistente (400 pelo VO `Email`) e senha curta (400)
dariam o **mesmo status mas corpo diferente** — o corpo reabriria o oráculo de
enumeração que o 401 genérico existe para fechar.

⚠️ **A resposta NUNCA inclui `senhaHash`.** O `user` acima é `UserOutputDto`.

### `POST /auth/forgot-password` ⚠️ a resposta é SEMPRE a mesma

```json
{ "email": "pessoa@example.com" }
```

Resposta `202` — **sempre**, e ela **não diz** se a conta existe: um "não
encontramos essa conta" seria um oráculo de cadastro (e o login, que já tem
a mesma regra, seria desmentido por aqui). O link com o token sai pelo
**email**.

O `429` é do limite de envio (5/h por `(IP, destinatário)`) — e ele é sobre a
REQUISIÇÃO, não sobre a existência da conta.

⚠️ (revisão do PR #208) O **limite por destinatário** (3 envios por hora na
chave `reset:<e-mail>`, registrado em `envios_por_destinatario`) é
**silencioso**: a resposta continua `202`, porque um `429` aqui diria que a
conta existe. E consumir um token **invalida os outros tokens pendentes da
conta** — dois pedidos não deixam dois links válidos.

### `POST /auth/reset-password`

```json
{ "token": "a1b2…(64 hex)", "novaSenha": "uma senha nova com 8+ caracteres" }
```

Resposta `200` — ou `400` com a **mesma** mensagem para token inexistente,
usado ou expirado (três recusas com três textos diriam qual dos três
aconteceu). A troca **revoga todas as sessões** da conta.

### `POST /auth/refresh`

```json
{ "refreshToken": "eyJhbGciOi…" }
```

Devolve o **mesmo par de tokens** do login — **sem** o `user`: o `RefreshOutput`
tem só `accessToken` e `refreshToken`. `401` para refresh token ausente,
expirado ou inválido.

⚠️ **O refresh token é de uso ÚNICO (#132).** O `jti` apresentado é consumido
(rotacionado) e o par novo vem com um `jti` novo. apresentar o mesmo token
de novo é `401` — e, se passar de 30 s, é lido como **replay** e derruba a
sessão da conta (a janela de 30 s é para o uso concorrente — retry de
cliente, duas abas — que não é ataque).

### `POST /auth/logout`

```json
{ "refreshToken": "eyJhbGciOi…" }
```

Revoga o `jti` do refresh token apresentado. Devolve `{ "revogado": true }`.
`401` para refresh token ausente, expirado ou inválido.

⚠️ **O corpo é o MESMO do `/auth/refresh`** — é o refresh token que é a
credencial. A rota é `@Public()` por isso (ver §1).

### `GET /auth/me`

Sem body. Devolve o perfil do usuário da sessão, resolvido pelo `sub` do token.
`401` quando a sessão não existe.

## §4. Erros

| Status | Quando |
|--------|--------|
| `400`  | Payload inválido (Zod no boundary, ou VO de domínio) |
| `401`  | Credenciais inválidas — **genérico, por decisão de segurança** |
| `423`  | Conta travada por tentativas de login — **só no `login`** |
| `429`  | Limite de requisições excedido — no `login` (por `(IP, e-mail)`) e no `forgot-password` (por `(IP, destinatário)`) |

⚠️ **A mensagem de `401` é a mesma para e-mail inexistente e senha errada.**
`InvalidCredentialsException` não distingue os dois casos, e
`Argon2PasswordHasher.verify()` **não lança** para digest malformado — devolve
`false`, porque um `TypeError` da lib escapando viraria `500` e distinguiria
"registro corrompido" (500) de "credencial errada" (401). Esse é o vetor de
enumeração de contas que o 401 genérico fecha.

O spec e2e `apps/web/e2e/f7-login.spec.ts` compara **o texto** das duas telas, e não
apenas a presença do erro — um `toBeVisible()` passaria com as duas mostrando
mensagens diferentes.

⚠️ **O `429` do login é por `(IP, e-mail)`, não só por IP.** O teto global de
`THROTTLE_LIMIT` por IP é a rede larga: "muitas senhas contra UM e-mail" nunca
esgota o bucket de nenhum IP do atacante, e um IP único de verdade (NAT, VPN)
tranca a rede inteira atrás de quem errou a senha uma vez. Por isso existe um
throttler **nomeado** `'login'`, com chave `(IP, e-mail)` e
`LIMITE_LOGIN_POR_MINUTO = 5` (NIST SP 800-63B), que se **soma** ao global. O
dono da política é `infrastructure/http/throttle-do-login.ts` — o `@Throttle`
da rota saiu, porque no `@nestjs/throttler@6.8.0` o decorator com a chave
`'default'` **substituía** o teto do módulo em vez de virar um segundo balde
(o próprio `throttle-do-login.ts` registra a medida: 1 IP + 200 e-mails
diferentes → 200 permitidas).

O `forgot-password` tem um terceiro throttler, `'envio'` (chave
`(IP, destinatário)`): nem o global nem o do login protegem o **envio**, que é
barato e viraria enxurrada de email na caixa de uma pessoa.

⚠️ **O `forgot-password` tem ainda um limite por destinatário, que não depende
de IP** — `LIMITE_DE_EMAILS_POR_DESTINATARIO = 3` por hora, com **recusa
silenciosa** (resposta idêntica, nunca `429`). É ele que segura quem varia o IP;
o detalhe está em §3.

### §4.1 Lockout por conta — o `423`

O `429` conta **requisições** de um par `(IP, e-mail)`; o lockout conta
**falhas por e-mail normalizado** — de conta existente ou não. São dois
controles diferentes, e o segundo é o que o NIST SP 800-63B pede (5 tentativas
**por conta**): o `login-lockout.port.ts` registra a medida no guard real — 10
IPs distintos × 5 tentativas contra a mesma conta passavam 50 de 50 pelo `429`.

| Peça | Valor | Onde |
|---|---|---|
| Limite | `LIMITE_DE_TENTATIVAS_DE_LOGIN = 5` falhas | `domain/ports/login-lockout.port.ts` |
| Janela | `JANELA_DE_LOCKOUT_DE_LOGIN_MS = 15 min` | idem |
| Chave | e-mail **normalizado** (trim + lowercase) por `Email.create` no login; o port recebe o valor já normalizado | `auth-use-cases.ts` |
| Resposta | `423` (`ContaBloqueadaException`), **antes** de conferir a senha | `auth-use-cases.ts` |

A contagem é **atômica** (dois logins errados simultâneos contam 2) e a janela
expirada conta como zero. Zeram o contador o **login bem-sucedido** e o
`POST /auth/reset-password`. Quem **destrava** a conta é a expiração da janela de
15 min — ou o reset de senha, que chama `limpar`: enquanto a janela não expira, o
`423` sai **antes** de conferir a senha, e nem a vítima consegue produzir o
sucesso — quem repete 5 falhas a cada janela mantém a conta travada. O `limpar`
do login evita só o acúmulo de falhas antigas. O evento
`ContaBloqueadaEvent` (construído em `domain/travamento-de-conta.ts`) é o que
dispara o email de aviso — e ele só sai quando a conta **existe** e a contagem
chega a 5, uma vez.

### §4.2 Login em dispositivo novo

`domain/registro-de-dispositivo.ts` decide se o login é de um dispositivo
ainda não visto e, quando é, devolve o `LoginEmDispositivoNovoEvent` (que vira
email). O banco guarda só o **SHA-256** do user-agent (`user_devices`) — nunca
o user-agent em claro, que é fingerprint de navegador; o nome que aparece no
email é o user-agent **encurtado** (corte no primeiro `;` **depois** do primeiro
`)`; sem `;` depois do `)`, o user-agent vai inteiro; sem `)`, o corte é no
primeiro `;` — tudo limitado pelo teto de 80 caracteres). ⚠️ O user-agent é
**falsificável**: o aviso é informacional, não um segundo fator.

## §5. Configuração

| Variável | Obrigatória | Default | Efeito |
|----------|-------------|---------|--------|
| `JWT_SECRET` | **sim** | **nenhum** | Recusa o boot se ausente, em qualquer `NODE_ENV` |
| `JWT_ACCESS_TTL` | não | `15m` | TTL do access token |
| `JWT_REFRESH_TTL` | não | `7d` | TTL do refresh token |
| `THROTTLE_TTL_MS` | não | `60000` | Janela do limite global por IP |
| `THROTTLE_LIMIT` | não | `100` | Tentativas por IP na janela |

`LIMITE_LOGIN_POR_MINUTO` **não** é variável de ambiente: é constante em
`throttle-do-login.ts`, porque um teto de login que a configuração afrouxa é um
controle de segurança que alguém afrouxa. O mesmo vale para o lockout
(`LIMITE_DE_TENTATIVAS_DE_LOGIN`, `JANELA_DE_LOCKOUT_DE_LOGIN_MS`).

O fallback é `\|\|` e não `??` **de propósito**: `JWT_ACCESS_TTL=` vazio numa
linha de `.env` chega como string vazia, e `??` deixaria passar um
`expiresIn: ''`.

## §6. O que o JWT não garante (e o que passou a garantir)

**O ACCESS token continua stateless** — um access token já emitido não é
revogado; ele expira em 15 minutos, e é esse prazo que limita a janela de um
access token vazado.

**O REFRESH token passou a ser revogável (#132).** Ele carrega um `jti` que
está no registro (`refresh_tokens`), e:

- `POST /auth/logout` **revoga** o `jti` apresentado — o "sair" do web não é
  mais só apagar o cookie;
- `POST /auth/refresh` **consome** o `jti` apresentado (rotação) e emite um
  par novo — um refresh token é de **uso único**;
- um `jti` **já revogado** que reaparece é **replay** — e derruba a sessão da
  conta (com uma janela de 30 s para o uso concorrente, que não é ataque).

O que continua **sem** revogação: o **soft-delete** não revoga os tokens
emitidos — mas `POST /auth/refresh` é **recusado (401)** para conta apagada
(`renovar()` recarrega o usuário), então a sessão morre na próxima renovação; o
access token stateless ainda vale até expirar (15 min). E o que **passou** a
derrubar: `POST /auth/reset-password` **revoga todas as sessões** da conta
(`revogarTodosDoUsuario`), além de invalidar os outros tokens de recuperação
pendentes. O desenho inteiro está no
[ADR-0007](../adr/0007-refresh-token-revogavel.md).

## Ver Também

- [`users.md`](./users.md) — o BC de onde `auth` lê e escreve usuário.
- [`../superpowers/plans/2026-10-08-login-usuario-senha.md`](../superpowers/plans/2026-10-08-login-usuario-senha.md) — plano da demanda.