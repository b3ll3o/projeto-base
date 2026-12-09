# System Design — Contexto e Contêineres

> **Nível C4:** L1 (contexto do sistema) + L2 (contêineres).
> **Medido em 2026-12-07:** a topologia abaixo confere com `docker-compose.yml`
> (`docker compose --profile observability config --services` → **9**
> serviços: 5 sem profile, 4 no profile `observability`) e com
> `apps/api/src/main.ts` + `apps/api/src/worker.ts`.
> **Dono do desenho:** este documento. **Dono das decisões:** cada ADR
> citado. **Dono do fluxo detalhado:** `docs/flows/`.

---

## §1. C4 — Nível 1: o contexto

O sistema é um **sistema de gestão multi-empresa**: uma conta global, N
empresas, e um perfil **dentro** de cada empresa. O ator principal não é o
usuário final — é o **administrador da empresa**, que opera no tenant que
escolheu.

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif","primaryColor":"#dbeafe","primaryTextColor":"#1e3a8a","primaryBorderColor":"#1d4ed8","secondaryColor":"#dcfce7","tertiaryColor":"#fef3c7","lineColor":"#64748b","textColor":"#0f172a","mainBkg":"#f8fafc","background":"#ffffff","clusterBkg":"#f8fafc","clusterBorder":"#cbd5e1","edgeLabelBackground":"#ffffff","fontSize":"14px","actorBkg":"#dbeafe","actorBorder":"#1d4ed8","actorTextColor":"#1e3a8a","signalColor":"#334155","signalTextColor":"#334155","labelBoxBkgColor":"#dbeafe","labelBoxBorderColor":"#1d4ed8","labelTextColor":"#1e3a8a","noteBkgColor":"#fef3c7","noteBorderColor":"#b45309","noteTextColor":"#78350f","activationBkgColor":"#ede9fe","activationBorderColor":"#6d28d9"},"flowchart":{"curve":"basis","nodeSpacing":45,"rankSpacing":55,"padding":12,"htmlLabels":true,"useMaxWidth":true},"sequence":{"useMaxWidth":true,"wrap":true,"diagramMarginX":20,"diagramMarginY":10},"er":{"layoutDirection":"LR","entityPadding":12,"minEntityWidth":140}}}%%
flowchart TB
  subgraph atores["Pessoas"]
    admin(["Administrador<br/><small>opera a empresa escolhida</small>"])
    membro(["Colaborador<br/><small>perfil próprio na empresa</small>"])
    visitante(["Visitante<br/><small>sem conta</small>"])
  end

  subgraph sistema["projeto-base — Sistema de Gestão Multi-empresa"]
    web["Web<br/><small>Next.js 15 · App Router · Server Actions</small>"]
    api["API<br/><small>NestJS 12 + Fastify · DDD/Hexagonal</small>"]
    pg[("Dados<br/><small>PostgreSQL 16 · RLS por empresa</small>")]
    fila[("Fila<br/><small>Redis 7.4 · BullMQ</small>")]
    worker["Worker de email<br/><small>Node · dispatcher + consumidor</small>"]
  end

  admin -->|"HTTPS · sessão"| web
  membro -->|"HTTPS · sessão"| web
  visitante -->|"HTTPS"| web
  web -->|"HTTP · Bearer + X-Tenant-Id"| api
  api -->|"Prisma · escopo de empresa + outbox"| pg
  worker -->|"BullMQ · enfileira e consome"| fila
  worker -->|"Prisma · credencial de sistema"| pg
  worker -->|"SMTP"| externo(["Servidor SMTP<br/><small>fora do sistema</small>"])

  classDef ator fill:#ede9fe,stroke:#6d28d9,color:#2e1065,stroke-width:1px
  classDef app fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a,stroke-width:1px
  classDef dado fill:#dcfce7,stroke:#15803d,color:#14532d,stroke-width:1px

  class admin,membro,visitante ator
  class web,api,worker app
  class pg,fila dado
```

**O que o diagrama afirma, e onde cada afirmação mora:**

| Afirmação | Dono |
|---|---|
| O browser **nunca** fala com a API — todo tráfego passa por Server Action | `apps/web/lib/sessao.ts:9-14` |
| A API exige `Authorization: Bearer` e, opcionalmente, `X-Tenant-Id` | [ADR-0004](../adr/0004-tenancy-multi-empresa.md) |
| O banco isola por empresa **na camada de banco**, não só na aplicação | [ADR-0004](../adr/0004-tenancy-multi-empresa.md) |

---

## §2. C4 — Nível 2: os contêineres

Nove serviços no Compose — mas **cinco sobem sempre** e **quatro só com o
profile `observability`**. A rede **é** parte do desenho: três redes, e a
regra de isolamento entre elas.

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif","primaryColor":"#dbeafe","primaryTextColor":"#1e3a8a","primaryBorderColor":"#1d4ed8","secondaryColor":"#dcfce7","tertiaryColor":"#fef3c7","lineColor":"#64748b","textColor":"#0f172a","mainBkg":"#f8fafc","background":"#ffffff","clusterBkg":"#f8fafc","clusterBorder":"#cbd5e1","edgeLabelBackground":"#ffffff","fontSize":"14px","actorBkg":"#dbeafe","actorBorder":"#1d4ed8","actorTextColor":"#1e3a8a","signalColor":"#334155","signalTextColor":"#334155","labelBoxBkgColor":"#dbeafe","labelBoxBorderColor":"#1d4ed8","labelTextColor":"#1e3a8a","noteBkgColor":"#fef3c7","noteBorderColor":"#b45309","noteTextColor":"#78350f","activationBkgColor":"#ede9fe","activationBorderColor":"#6d28d9"},"flowchart":{"curve":"basis","nodeSpacing":45,"rankSpacing":55,"padding":12,"htmlLabels":true,"useMaxWidth":true},"sequence":{"useMaxWidth":true,"wrap":true,"diagramMarginX":20,"diagramMarginY":10},"er":{"layoutDirection":"LR","entityPadding":12,"minEntityWidth":140}}}%%
flowchart TB
  subgraph sempre["Sempre ativos — sem profile"]
    direction LR
    webc["Container: Web<br/><small>Next.js 15 · porta 3001<br/>rede: frontend</small>"]
    apic["Container: API<br/><small>NestJS + Fastify · porta 3000<br/>redes: frontend + backend</small>"]
    pgc[("Container: Dados<br/><small>PostgreSQL 16<br/>rede: backend</small>")]
    redisc[("Container: Fila<br/><small>Redis 7.4 · AOF + noeviction<br/>rede: backend</small>")]
    workerc["Container: Worker<br/><small>Node · BullMQ · email<br/>rede: backend</small>"]
  end

  subgraph obs["Profile: observability"]
    direction LR
    otelc{{"Container: Coletor<br/><small>OTel Collector<br/>redes: frontend + observability</small>"}}
    tempoc{{"Container: Traces<br/><small>Tempo 2.5.0<br/>rede: observability</small>"}}
    promc{{"Container: Métricas<br/><small>Prometheus v2.54.1<br/>rede: observability</small>"}}
    grafc{{"Container: Painel<br/><small>Grafana 11.2.0<br/>rede: observability</small>"}}
  end

  webc -->|"HTTP · Bearer"| apic
  apic -->|"Prisma"| pgc
  workerc -->|"BullMQ"| redisc
  workerc -->|"Prisma · sistema"| pgc
  apic -.->|"OTLP"| otelc
  webc -.->|"OTLP / HTTP"| otelc
  otelc -.->|"traces"| tempoc
  otelc -->|"scrape :8889"| promc
  grafc -.->|"consulta"| tempoc
  grafc -.->|"consulta"| promc

  classDef app fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a,stroke-width:1px
  classDef dado fill:#dcfce7,stroke:#15803d,color:#14532d,stroke-width:1px
  classDef obs fill:#fef3c7,stroke:#b45309,color:#78350f,stroke-width:1px

  class webc,apic,workerc app
  class pgc,redisc dado
  class otelc,tempoc,promc,grafc obs
```

### §2.1 A regra de isolamento entre redes

| Rede | Quem entra | Regra |
|---|---|---|
| `frontend` | `web`, `api`, `otel-collector` | a camada que **serve página** e a que **fala HTTP** |
| `backend` | `postgres`, `redis`, `api`, `worker` | a camada de **dados e fila** — o web não alcança o banco nem a fila |
| `observability` | `otel-collector`, `tempo`, `prometheus`, `grafana` | a stack que **mostra** o que a aplicação fez **não precisa alcançar o `postgres`**, nem é alcançável a partir do `web` |

> A justificativa da terceira rede está no próprio Compose
> (`docker-compose.yml:510-518`): a observabilidade é separada **de
> propósito**, para o painel não virar uma porta de entrada para o banco.

### §2.2 O que cada contêiner é, em uma frase

| Contêiner | Imagem | O que é | Dono do detalhe |
|---|---|---|---|
| **Web** | build de `apps/web/Dockerfile` | Servidor Next.js que serve a UI e executa as Server Actions | [`docs/web/rotas.md`](../web/rotas.md) |
| **API** | build de `apps/api/Dockerfile` | API HTTP NestJS sobre Fastify, com os 7 bounded contexts | [`docs/api/`](../api/) |
| **Dados** | `postgres:16-alpine` (por digest) | Banco único; fonte de registro do sistema | [`docs/system-design/dados.md`](./dados.md) |
| **Fila** | `redis:7.4-alpine` (por digest) | Broker do BullMQ, **só** fila: AOF ligado e `noeviction`, para um job confirmado não sumir | [`docs/system-design/dados-email.md`](./dados-email.md) |
| **Worker** | build de `apps/api/Dockerfile` (`node dist/worker.js`) | Processo separado que lê a outbox com a **credencial de sistema**, enfileira e envia por SMTP; ⚠️ em dev só a `api` aponta para o `mailpit` — o `worker` **não** está no `docker-compose.dev.yml`, então herda o serviço base (`target: prod`, `env_file: .env.production`) e usa o `SMTP_*` de lá — não o `mailpit` | [`docs/api/mail.md`](../api/mail.md) · [ADR-0014](../adr/0014-email-transacional.md) |
| **Coletor** | `otel/opentelemetry-collector-contrib:0.103.0` | Recebe OTLP, aplica sampling, exporta | [`docs/runbooks/observabilidade.md`](../runbooks/observabilidade.md) |
| **Traces** | `grafana/tempo:2.5.0` | Guarda os traces | idem |
| **Métricas** | `prom/prometheus:v2.54.1` | Scrape as métricas do coletor | idem |
| **Painel** | `grafana/grafana:11.2.0` | Tela | idem |

### §2.3 O que este desenho **não** tem

- ❌ **Cache distribuído.** O Redis existe, mas é **só fila** (BullMQ): o
  único cache é **in-process**, de 5 s, e ele é do **perfil**, não do dado
  (ver [`seguranca.md`](./seguranca.md) §Autorização).
- ❌ **Barramento de eventos genérico.** A fila é **uma** e tem um dono: o
  email transacional. Não há broker de eventos de domínio — quem precisa
  saber descobre por leitura, exceto o email, que é assíncrono por decisão
  ([ADR-0014](../adr/0014-email-transacional.md)).
- ❌ **Service mesh / API gateway.** A borda é o próprio web.
- ❌ **CDN / edge no caminho da aplicação.** A Cloudflare aparece num
  **runbook de verificação da conta** (TLS, HSTS, MFA, DNSSEC) — ele entrega
  o contrato de conferência, para uma pessoa, no dashboard
  ([`docs/runbooks/cloudflare-edge.md`](../runbooks/cloudflare-edge.md)); não
  é um componente do caminho da requisição.

---

## §3. A fronteira de confiança

Três fronteiras, e cada uma tem **um** mecanismo de defesa — não três.

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif","primaryColor":"#dbeafe","primaryTextColor":"#1e3a8a","primaryBorderColor":"#1d4ed8","secondaryColor":"#dcfce7","tertiaryColor":"#fef3c7","lineColor":"#64748b","textColor":"#0f172a","mainBkg":"#f8fafc","background":"#ffffff","clusterBkg":"#f8fafc","clusterBorder":"#cbd5e1","edgeLabelBackground":"#ffffff","fontSize":"14px","actorBkg":"#dbeafe","actorBorder":"#1d4ed8","actorTextColor":"#1e3a8a","signalColor":"#334155","signalTextColor":"#334155","labelBoxBkgColor":"#dbeafe","labelBoxBorderColor":"#1d4ed8","labelTextColor":"#1e3a8a","noteBkgColor":"#fef3c7","noteBorderColor":"#b45309","noteTextColor":"#78350f","activationBkgColor":"#ede9fe","activationBorderColor":"#6d28d9"},"flowchart":{"curve":"basis","nodeSpacing":45,"rankSpacing":55,"padding":12,"htmlLabels":true,"useMaxWidth":true},"sequence":{"useMaxWidth":true,"wrap":true,"diagramMarginX":20,"diagramMarginY":10},"er":{"layoutDirection":"LR","entityPadding":12,"minEntityWidth":140}}}%%
flowchart TB
  navegador(["Browser<br/><small>não confiável</small>"])

  subgraph f1["Fronteira 1 — borda"]
    webg["Web<br/><small>Server Actions<br/>cookies httpOnly</small>"]
  end

  subgraph f2["Fronteira 2 — serviço"]
    apig["API<br/><small>JwtAuthGuard · PermissionsGuard<br/>FeatureFlagGuard · Throttler</small>"]
  end

  subgraph f3["Fronteira 3 — dados"]
    pgg[("PostgreSQL<br/><small>RLS por empresa</small>")]
  end

  navegador -->|"HTTPS"| webg
  webg -->|"HTTP interno"| apig
  apig -->|"Prisma · escopo"| pgg

  classDef ator fill:#ede9fe,stroke:#6d28d9,color:#2e1065,stroke-width:1px
  classDef app fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a,stroke-width:1px
  classDef dado fill:#dcfce7,stroke:#15803d,color:#14532d,stroke-width:1px
  classDef seg fill:#fee2e2,stroke:#b91c1c,color:#7f1d1d,stroke-width:1px

  class navegador ator
  class webg,apig app
  class pgg dado
```

| Fronteira | O que atravessa | Quem decide | Falha em profundidade |
|---|---|---|---|
| **1 — borda** | HTTPS do browser | Next.js: cookie `httpOnly`, CSP, `X-Tenant-Id` **não** httpOnly (é escolha de UI, não credencial) | helmet + CORS whitelist na API (`main.ts:48-91`) |
| **2 — serviço** | HTTP interno + `Authorization: Bearer` | `JwtAuthGuard` + `PermissionsGuard` + `FeatureFlagGuard` | validação Zod no boundary **e** VO no domínio |
| **3 — dados** | Prisma, com escopo | **o banco**, pela policy | RLS: o app erra e ainda assim lê zero linhas |

> **A fronteira 3 é a única que sobrevive ao bug.** As duas primeiras
> dependem do código estar certo; a terceira depende do **banco** recusar.
> Por isso ela é a que o [ADR-0004](../adr/0004-tenancy-multi-empresa.md)
> trata em detalhe.

---

## §4. Trade-offs: o que foi decidido, e o que se pagou

Cada linha é uma decisão **já registrada** — o motivo completo está no ADR
citado. Aqui está o resumo e **o preço**.

| Decisão | Alternativa rejeitada | O que se paga |
|---|---|---|
| **Schema único + `tenant_id` + RLS** | schema-per-tenant, db-per-tenant | o isolamento não é por schema: `users` e `users_history` **não** têm `tenant_id` e são isolados por `usuario_no_escopo()`, que faz `EXISTS` sobre `tenant_memberships` — a policy mais cara do banco |
| **Bucket de sistema por credencial** | bucket concedido por GUC (`app.tenant_id = '*'`) | são **duas** URIs e **dois** papéis; `SYSTEM_DATABASE_URL` é obrigatória fora de `development` |
| **Contexto de empresa no header**, não no token | claim `tenant_id` no JWT | trocar de empresa **não** emite token novo — e o token continua sendo de identidade |
| **Refresh token revogável** (tabela `refresh_tokens`) | JWT stateless sem registro | a tabela é `REVOKE` de `app_runtime`: login/refresh/logout falam com ela pela **credencial de sistema** |
| **`FORCE ROW LEVEL SECURITY` não usado** | forçar RLS até o dono | migrations e seed continuam podendo escrever em tudo — quem audita isolamento tem de perguntar **quem conecta** |
| **Perfil por membership** (`tenant_memberships.profile_id`) | coluna `tenant_id` na conta | uma conta pode estar em N empresas, e o perfil **por empresa** só é representável com a tabela de vínculo |
| **JWT stateless** no access token | sessão no servidor | revogar o access token **não** é operação; o que é revogável é o refresh |
| **Sem cache distribuído** | Redis | leitura de perfil vai ao banco a cada request (há um cache in-process de 5 s — ver §7) |

---

## §5. O contrato HTTP: a **política**, não a lista

> A lista de endpoints **não** é deste documento. Ela é de
> [`docs/api/<bc>.md`](../api/) (o contrato legível) e do
> `apps/api/openapi.json` versionado (o contrato gerado). Aqui só mora a
> **política**.

| Regra | Valor | Onde |
|---|---|---|
| Prefixo | `/api/v1` — o prefixo é **global**, definido uma vez | `apps/api/src/main.ts:41` |
| Versionamento | breaking change abre `/api/v2`; o `v1` não se reescreve | política do time |
| Verificação de drift | o `openapi.json` versionado é comparado com o gerado no preflight | gate `check-openapi-contract` |
| Formato de erro | **shape** RFC 7807 (Problem Details) servido como `application/json` — o repo **não** emite `application/problem+json` | `shared/infrastructure/http/global-exception.filter.ts:74` |
| Documentação viva | o Swagger só existe em `development` — **salvo** `SWAGGER_ENABLED=true`, que tem precedência nos dois sentidos | `shared/infrastructure/http/swagger-habilitado.ts` |

**Rotação de rota por perfil (frontend)**: o catálogo é
[`docs/web/rotas.md`](../web/rotas.md).

---

## §6. Onde o caminho detalhado mora

Este documento desenha a **topologia**. O caminho de um request, passo a
passo, tem dono próprio — e não é este:

| Caminho | Dono |
|---|---|
| `POST /users` completo (validação → aggregate → auditoria → 409) | [`docs/flows/http-api/http-api-users-create/flow.md`](../flows/http-api/http-api-users-create/flow.md) |
| Composição dos módulos NestJS | [`docs/flows/http-api/http-api-nestjs-module-composition/` — a IR](../flows/http-api/http-api-nestjs-module-composition/http-api-nestjs-module-composition.architecture.json) |
| Topologia do Compose em dev | [`docs/flows/ci-cd-and-defenses/docker-compose-local-stack/` — a IR](../flows/ci-cd-and-defenses/docker-compose-local-stack/docker-compose-local-stack.architecture.json) |
| Pipeline de telemetria | [`docs/flows/telemetry-observability/telemetry.collector.otlp.pipeline.dataflow/` — a IR](../flows/telemetry-observability/telemetry.collector.otlp.pipeline.dataflow/telemetry.collector.otlp.pipeline.dataflow.dataflow.json) |
| Health check | [`docs/flows/http-api/http-api-health-check/flow.md`](../flows/http-api/http-api-health-check/flow.md) |

> **Por que o corte por profile e as redes não estão nos `flow.md`:** os
> fluxos descrevem **sequência**, e o corte por profile é **condição de
> implantação**. É o que este §2 acrescenta.

---

## Ver Também

- [`./modulo.md`](./modulo.md) — o nível 3: como um bounded context é
  construído.
- [`./dados.md`](./dados.md) — onde o dado mora.
- [`./seguranca.md`](./seguranca.md) — as ameaças e as defesas.
- [`./operacao.md`](./operacao.md) — telemetria, SLO, escala, ambientes.
- [`../STACK.md`](../STACK.md) — o dono das versões.

---

**Mantido por:** projeto-base contributors
**Versão do documento:** 1.0.0
