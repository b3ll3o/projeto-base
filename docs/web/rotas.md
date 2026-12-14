# Catálogo de rotas — `apps/web`

> Medido em **2026-12-09**. Fonte da verdade: o código de `apps/web/app/**`,
> `apps/web/lib/**` e `apps/web/components/**`. Este doc é **reference**
> (Diátaxis): responde "o que é isto, exatamente?", não "como eu faço X?".
>
> O gate [`check-doc-coverage`](../../.tooling/scripts/ci/check-doc-coverage.ts)
> mede este arquivo: para cada `page.tsx` / `route.ts` sob `apps/web/app/`, o
> **path relativo ao repo** tem de aparecer aqui. É por isso que a coluna
> **Arquivo** traz o path completo (`apps/web/app/...`) e não só a URL.

## §1. Como ler

| Coluna | Significado |
|---|---|
| **Rota** | URL pública. Segmentos dinâmicos aparecem como `[param]`. |
| **Arquivo** | Path relativo ao repo — a chave que o gate mede. |
| **Server ou Client** | `Server Component` roda no servidor Node; `Route Handler` é um `route.ts`. **Nenhuma das 15 páginas é Client Component** (contagem em §11): a interatividade chega por Client Component filho (ver §6). |
| **O que faz** | Uma frase, com o que a pessoa vê. |
| **Guard** | O que impede o acesso quando a pessoa não tem o que precisa. |

O guard de `/admin/*` é compartilhado e **distingue três causas** —
`apps/web/app/admin/guard-admin.tsx`:

| Situação | Resposta |
|---|---|
| Sem sessão / `401` | `redirect('/login')` |
| `403` | Tela "Acesso restrito" |
| `5xx` / timeout / rede | Tela "Serviço indisponível", com botão de recarregar |

## §2. Rotas públicas

| Rota | Arquivo | Server ou Client | O que faz | Guard |
|---|---|---|---|---|
| `/` | `apps/web/app/page.tsx` | Server Component | Tela inicial; texto estático "Projeto Base". | — |
| `/login` | `apps/web/app/login/page.tsx` | Server Component | Formulário de login. Traduz `?cadastrado=1`, `?empresa=1` e `?convite=<token>` em aviso na tela. | — |
| `/users/novo` | `apps/web/app/users/novo/page.tsx` | Server Component | Cadastro de usuário. Aceita `?convite=<token>` e repassa o token ao formulário. | — (`POST /users` é `@Public()` na API) |

> ⚠️ `/users/novo` é pública **por escolha**: exigir sessão ali só fechava a
> porta de quem ainda não tem conta. A listagem `/users` é a protegida.

## §3. Rotas autenticadas

| Rota | Arquivo | Server ou Client | O que faz | Guard |
|---|---|---|---|---|
| `/users` | `apps/web/app/users/page.tsx` | Server Component | Lista os usuários do **escopo atual** (`GET /users?limit=20`): os membros da empresa quando há cookie `tenant_id`; sem ele, a base **inteira** para quem tem perfil global, e só a própria linha para quem não tem perfil global nem `users.read` — ver a nota abaixo. Cada um como card (nome, e-mail e a versão `v{n}`). Ações do cabeçalho: "Cadastrar usuário" e "Sair". **O card só é CLICÁVEL para quem administra em ALGUM escopo** (administrador do sistema **ou** DONO da empresa) — para os demais, é texto e não abre o detalhe. | `exigirSessao()` → `redirect('/login')`. `401` da API também vai ao login. |
| `/empresa/nova` | `apps/web/app/empresa/nova/page.tsx` | Server Component | Cria a empresa; quem cria entra como gerente. | `exigirSessao()` → `redirect('/login')`. |
| `/me/profile` | `apps/web/app/me/profile/page.tsx` | Server Component | Perfil do usuário logado e as permissões efetivas (read-only). | `obterMeuPerfil()`: sem sessão / `401` → login; `403` → "Acesso restrito"; `5xx`/timeout/rede → "Serviço indisponível". |
| `/convite/[token]` | `apps/web/app/convite/[token]/page.tsx` | Server Component | Porta de entrada do convite. Sem sessão, manda para `/users/novo?convite=<token>`; com sessão, mostra o botão de aceitar. | Token precisa casar `ehTokenDeConvite` (64 hex); fora disso, "Convite inválido". |

> ⚠️ `/me/profile` usa a **mesma tabela e as mesmas telas** do guard de §1, mas em
> classificação **separada** (`telaDaFalhaDeLeitura` em
> `apps/web/app/me/profile/page.tsx:49`, não `vereditoDoPerfil()`): `403` é
> "Acesso restrito", não login, e só `me === null` (sem sessão / `401`) faz
> `redirect('/login')`. As respostas hoje coincidem, mas não há dono único.
>
> ⚠️ O link da listagem para `/users/[id]` existe para quem administra em
> ALGUM escopo — o **administrador do sistema** e o **DONO** da empresa. Para
> os demais (o `membro`), a linha é texto: o guard do `/users/[id]` (abaixo)
> recusa com "Acesso restrito".
>
> ⚠️ **O que decide o link é o ESCOPO do ator — e não o recorte da listagem.**
> O recorte de `GET /users` é do tenant **quando há cookie `tenant_id`**; sem
> ele (o administrador do sistema não tem empresa), a listagem sai no bucket
> GLOBAL e mostra a base INTEIRA (o carve-out de `users.controller.ts`) — e é
> por isso que o clique para o detalhe faz sentido para os DOIS.
>
> ⚠️ A leitura do perfil é TOLERANTE, mas não MUDO: ela tem TRÊS vereditos
> (`sim` / `nao` / `indisponivel`), e o terceiro AVISA na tela. Sem o aviso,
> uma API fora do ar no perfil produzia a MESMA tela de "não é admin" — e o
> administrador via a lista sem link sem nenhuma explicação. A listagem nunca
> cai por causa dessa leitura.
>
> ⚠️ A leitura do perfil é MEMOIZADA por requisição (`React.cache`, em
> `lib/perfil.ts`): o `Sidebar` (o layout) e a página leem o MESMO perfil, e
> o dedupe automático do Next não cola — ele é opt-out quando a requisição
> leva `signal`, e o `ApiClient` sempre manda um.

## §4. Rotas de administração

| Rota | Arquivo | Server ou Client | O que faz | Guard |
|---|---|---|---|---|
| `/admin/users` | `apps/web/app/admin/users/page.tsx` | Server Component | Atribui ou troca o perfil de cada usuário, em **cards** (um `select` + "Salvar" por card); no escopo da empresa não há a opção "sem perfil". | `exigirSessao()` + `exigirAdmin()` — `isAdmin` **da empresa**. |
| `/admin/profiles` | `apps/web/app/admin/profiles/page.tsx` | Server Component | Perfis como **cards clicáveis** (nome, slug, admin, sistema, nº de permissões), **agrupados por empresa** (na sessão de SISTEMA, sem empresa no cookie, o admin vê os perfis de todas; os globais ficam em "Sistema (global)"). O clique no card abre as **pessoas do perfil** (`?perfil=<id>`), e o clique na pessoa abre a **ficha dela** (`?usuario=`). | `exigirAdmin()` — `isAdmin` **da empresa**. |
| `/admin/profiles/new` | `apps/web/app/admin/profiles/new/page.tsx` | Server Component | Cria um perfil: slug, nome, descrição e permissões iniciais. | `exigirAdmin()` — `isAdmin` **da empresa**. |
| `/admin/profiles/[slug]` | `apps/web/app/admin/profiles/[slug]/page.tsx` | Server Component | Detalhe do perfil: flags, metadados e permissões. O segmento é o **slug** (o que o admin digita) ou o **ID** (o que a lista aponta — o slug se repete entre empresas). O slug só resolve quando é de UM perfil só na lista; ambíguo, é 404. O cabeçalho diz a empresa do perfil. | `exigirAdmin()` — `isAdmin` **da empresa**. |
| `/admin/flags` | `apps/web/app/admin/flags/page.tsx` | Server Component | Liga e desliga feature flags, para o sistema inteiro. | `exigirAdminDoSistema()` — `isAdmin` **global** (`tenantId === null`). |
| `/admin/tenancy` | `apps/web/app/admin/tenancy/page.tsx` | Server Component | Inventário da tenancy: empresas com seus membros, e usuários com suas empresas. Leitura pura. | `exigirSessao()` + `exigirAdminDoSistema(accessToken)` — `isAdmin` **global**. |
| `/users/[id]` | `apps/web/app/users/[id]/page.tsx` | Server Component | Detalhe de UMA pessoa: nome no `h1`, e-mail na descrição, os **cards** das empresas em que ela está inserida (nome, slug e o vínculo `papel: … · perfil: …`) e a seção **Histórico** — a tabela das versões de auditoria da pessoa (versão, o que houve, o nome e o e-mail de CADA versão, quando e quem mudou), da mais **recente** para a mais antiga. Cada card abre a empresa — **no escopo do SISTEMA**; no escopo da EMPRESA (o DONO) os cards são só as empresas **dele**, não abrem a página da empresa, e o **Histórico** não é entregue (é do admin do SISTEMA). | `exigirSessao()` + `exigirAdminGlobalOuDaEmpresa(accessToken)` — admin do **SISTEMA** ou DONO da empresa; o **escopo** que o guard devolve decide a leitura (inventário × `GET /users/:id/tenants`). |
| `/empresa/[id]` | `apps/web/app/empresa/[id]/page.tsx` | Server Component | Detalhe de UMA empresa: nome no `h1`, slug na descrição, e os membros em card (nome, e-mail, vínculo `papel: … · perfil: …`), com pesquisa por nome, e-mail, papel ou perfil e revelação em lotes de 12 ao rolar (`IntersectionObserver` sobre uma sentinela), com a contagem "Mostrando N de M" — só o total é `aria-live`. Cada card abre o detalhe da pessoa (`/users/[id]`). | `exigirSessao()` + `exigirAdminDoSistema(accessToken)` — `isAdmin` **global** (`tenantId === null`). |

> ⚠️ Os dois `isAdmin` **não são a mesma pessoa**: o da empresa é o perfil de
> DONO (`true` em toda empresa nova), e o global é o do bucket de SISTEMA.
> `/admin/flags`, `/admin/tenancy` e `/empresa/[id]` exigem o global — autorizar
> pelo sinal errado mostraria a base inteira para um gerente que a API recusa.
> `/users/[id]` é a ÚNICA que aceita **os dois**: o admin do SISTEMA lê o
> inventário e o DONO lê no escopo da empresa DELE (`GET /users/:id/tenants`,
> com o `X-Tenant-Id`) — e os cards dele são só os do escopo.
>
> ⚠️ **`/admin/profiles` tem TRÊS estados na MESMA URL**, e o estado é a query:
> a grade de perfis (sem query), as **pessoas do perfil** (`?perfil=<id>`) e a
> **ficha de uma pessoa** (`?perfil=<id>&usuario=<id>`). O `?perfil=` é o ID, e não o slug, porque o slug se repete entre empresas e o admin de SISTEMA vê a lista inteira; um link antigo com slug ainda abre o perfil quando o slug é de um só na lista. O id que não existe
> volta para a grade — é um ESTADO, não um recurso inexistente — e a grade
> **declara** que a URL não bateu (o `?usuario=` sem `?perfil=` também; com `?perfil=` fora da lista, só o do perfil). Vazio ou só espaço é o MESMO que ausente: `?perfil=` vazio não acusa, e com `?usuario=` preenchido acusa só a pessoa. O
> drill-down **não é uma rota nova** (`/admin/profiles/[slug]` é a tela de
> EDITAR o perfil). A lista tem UM dono (`apps/web/lib/usuarios.ts`), o mesmo
> que `/admin/users` lê, e o filtro é pelo perfil **efetivo no escopo**; a
> contagem e o vazio **dizem a lista que mediram** (a PRIMEIRA página, 100 —
> daí "nesta lista" nos dois buckets). O link da pessoa leva o `#ficha`: a
> ficha é renderizada ACIMA da lista e o Next.js não rola quando só a query
> muda — o fragmento a alinha no topo, sem Client Component (§7).
>
> ⚠️ **`/users/[id]` e `/empresa/[id]` são telas de ADMINISTRAÇÃO DO SISTEMA e
> mesmo assim NÃO moram sob `/admin/`.** A URL é a pessoa e a empresa
> **inspecionadas**, não uma seção do app: `/users/[id]` é o detalhe de quem
> estava na listagem `/users`, e `/empresa/[id]` é a empresa que o card abre.
> O critério que escolhe a seção deste doc é o **guard** — o mesmo de
> `/admin/tenancy` (`exigirSessao()` + `exigirAdminDoSistema(accessToken)`,
> `isAdmin` **global**, `tenantId === null`): pelo path, `/users/[id]` é rota
> autenticada (§3); pelo guard, é rota de administração (§4).
>
> ⚠️ A LEITURA DO INVENTÁRIO tem TRÊS respostas: `401` é sessão expirada (vai
> ao login), `403` é a API recusando o ator ("Acesso restrito") e o resto é
> serviço fora (retry). As três são do DONO único `telaDaFalhaDeLeitura`
> (`app/admin/guard-admin.tsx`) — a mesma tabela do guard, e as três telas que
> leem o inventário (`/admin/tenancy`, `/users/[id]`, `/empresa/[id]`).
>
> ⚠️ O HISTÓRICO de `/users/[id]` é a ÚNICA leitura desta tela que NÃO
> derruba a tela: a falha dele vira um `Alerta` DENTRO da seção — a pessoa e
> as empresas são o conteúdo principal, e o histórico é secundário. O `401` é
> a EXCEÇÃO: sessão expirada é login (`redirecionarParaLoginSeSessaoExpirada`,
> `app/admin/guard-admin.tsx`). E o `Alerta` DISTINGUE a causa: 403 e 404 não
> melhoram com retry — o "Tentar de novo" só aparece na falha transitória.
>
> O histórico é PAGINADO por cursor (`GET /admin/users/:id/history`) e a ordem
> é **descendente** — a versão mais RECENTE primeiro (a ordem é do port de
> auditoria, e o cursor aponta para as versões mais antigas). A tela pede **UMA
> página por visita**, com o cursor na URL (`?cursor=`), e a paginação tem DOIS
> links honestos: "ver as versões mais antigas" (troca a página) e "ver as
> versões mais recentes" (volta ao topo da trilha). A data é em pt-BR com o
> fuso **declarado** (`America/Sao_Paulo` — o
> servidor roda em UTC), e "quem mudou" é o nome **atual** de quem está no
> inventário — ou o id cru, quando a conta não está mais lá.
>
> ⚠️ A **pessoa apagada** aparece na tela mesmo sem estar no inventário (o
> inventário filtra `deletedAt: null`): a API entrega a trilha dela, e a tela
> tira o nome do `snapshot` da última versão — e DIZ que a pessoa foi apagada.
>
> ⚠️ O rótulo do VÍNCULO é `papel: … · perfil: …` — as duas partes NOMEADAS,
> porque o papel e o perfil podem ser a MESMA palavra (`gerente · gerente` é
> o caso comum) e o par solto parecia duplicata. E o `member` do enum da API
> é `membro` na tela: o dono da tradução é o `vinculo` (`lib/tenancy.ts`).

## §5. Route Handler

| Rota | Arquivo | Server ou Client | O que faz | Guard |
|---|---|---|---|---|
| `/api/health` | `apps/web/app/api/health/route.ts` | Route Handler (`GET`) | Responde `{ status: "ok", timestamp }`. `force-dynamic`. | — |

> ⚠️ A tela de "não encontrado" é `apps/web/app/not-found.tsx` — o arquivo que o
> Next renderiza quando a página chama `notFound()`. Sem ele, o 404 era a
> **página default do Next**: em inglês e sem o `<main>` do app. Ela não tem
> URL própria (é a resposta a qualquer path que não casa com uma rota), e o
> `check-doc-coverage` não a cobra — mas é uma tela do app, e as telas do app
> são pt-BR. As rotas que a chamam: `/admin/profiles/[slug]`, `/users/[id]` e
> `/empresa/[id]`.
>
> ⚠️ A SAÍDA dela é o **início** (`/`), e não a listagem de usuários: `/users`
> exige sessão (`exigirSessao()` → `redirect('/login')`), e quem erra a URL sem
> sessão recebia a tela de login por um link que prometia a lista. A home é
> pública — e o `Sidebar` do layout já oferece "Usuários" para quem tem sessão.

## §6. Server Actions

Duas formas no repo: **arquivo** com `'use server'` no topo (5) e **inline**,
declarada dentro do `page.tsx` (5) — **10 no total** (contagem reproduzida em
§11). As duas são invocadas por `<form action={...}>`.

### 6.1 Em arquivo (`'use server'` no topo)

| Action | Arquivo | O que faz | Redirect |
|---|---|---|---|
| `entrar` | `apps/web/app/login/actions.ts` | Valida com o schema Zod, `POST /auth/login`, **revoga o refresh token da sessão anterior** (`POST /auth/logout`), grava os dois tokens em cookie `httpOnly` e decide a empresa da sessão. | `/users`, `/empresa/nova` ou `/convite/<token>`. |
| `sair` | `apps/web/app/users/actions.ts` | Revoga o refresh token (`POST /auth/logout`) e apaga os cookies de sessão (os dois tokens **e** a empresa). | `/login`. |
| `cadastrarUsuario` | `apps/web/app/users/novo/actions.ts` | Valida e `POST /users`; com token, manda `destino.tipo='convite'`. | `/login?cadastrado=1`. |
| `criarEmpresaDoAtor` | `apps/web/app/empresa/nova/actions.ts` | `POST /tenants` e grava o cookie `tenant_id` da empresa nova. | `/users` (ou `/login?empresa=1` em `401`). |
| `aceitarConviteDoAtor` | `apps/web/app/convite/[token]/actions.ts` | `POST /invitations/accept` e grava o cookie `tenant_id` da empresa que convidou. | `/users` (ou `/login?convite=<token>` sem sessão / em `401`). |

### 6.2 Inline (dentro da página)

| Action | Arquivo | O que faz | Redirect |
|---|---|---|---|
| `atribuir` | `apps/web/app/admin/users/page.tsx` | Decide atribuir ou remover e faz `PUT /admin/users/:userId/profile`. | — (`revalidatePath('/admin/users')`). |
| `create` | `apps/web/app/admin/profiles/new/page.tsx` | Normaliza o slug e faz `POST /admin/profiles`. | `/admin/profiles/<slug>`. |
| `salvarMetadados` | `apps/web/app/admin/profiles/[slug]/page.tsx` | `PATCH /admin/profiles/:id` (nome e descrição). | — (`revalidatePath`). |
| `saveAuthorizations` | `apps/web/app/admin/profiles/[slug]/page.tsx` | `trocarPermissoes()` — revoga antes de conceder, uma chamada por permissão. | — (`revalidatePath`). |
| `alternar` | `apps/web/app/admin/flags/page.tsx` | `PUT /admin/feature-flags/:chave` com o estado final da linha. | — (`revalidatePath('/admin/flags')`). |

> ⚠️ `salvarMetadados` e `saveAuthorizations` **não engolem erro**: sem
> `revalidatePath`, o erro sobe e a tela não recarrega fingindo sucesso sobre um
> estado parcial.

## §7. Client Components

Sete arquivos com `'use client'` (fora de specs):

| Componente | Arquivo | Por que é client |
|---|---|---|
| `LoginForm` | `apps/web/components/login-form.tsx` | Valida no navegador enquanto a pessoa digita; `useActionState` + `startTransition`. |
| `CadastroUsuarioForm` | `apps/web/components/cadastro-usuario-form.tsx` | Idem, para o cadastro de usuário. |
| `EmpresaForm` | `apps/web/components/empresa-form.tsx` | Idem, para a criação de empresa. |
| `AceitarConvite` | `apps/web/app/convite/[token]/aceitar-convite.tsx` | `useActionState` para mostrar o erro na tela do convite. |
| `ErroDePagina` (default) | `apps/web/app/error.tsx` | Recebe o `reset()` do React — o Server Component que lançou já terminou. |
| `WebVitalsReporter` | `apps/web/src/telemetry/web-vitals-reporter.tsx` | Registra os callbacks de `web-vitals` no browser. |
| `MembrosDaEmpresa` | `apps/web/components/membros-da-empresa.tsx` | Pesquisa e revelação em lotes no navegador (`useState` + `IntersectionObserver`). |

> ⚠️ `apps/web/components/Sidebar.tsx` está na pasta de componentes, mas
> **não** é Client Component: é um Server Component async que decide no
> servidor se desenha o link "Admin".

## §8. Telemetria do browser

| Onde | Arquivo | O que faz |
|---|---|---|
| Web Vitals | `apps/web/src/telemetry/web-vitals-reporter.tsx` | Registra LCP, CLS, INP, FID e TTFB em histogramas OTel `web.vitals.{lcp,cls,inp,fid,ttfb}` (meter `projeto-base-web`). Side-effect no module-load, guardado por `typeof window !== 'undefined'`. |
| SDK web | `apps/web/instrumentation-client.ts` | `WebTracerProvider` + `OTLPTraceExporter` para `NEXT_PUBLIC_OTEL_EXPORTER_OTLP_ENDPOINT`; auto-instrumenta `fetch`, `document-load` e `user-interaction`. A URL precisa ser **absoluta** — relativa o exporter lança e aborta a hidratação. |
| SDK servidor | `apps/web/instrumentation.ts` | Shim por runtime: `nodejs` → `instrumentation.node.ts` (NodeSDK); `edge` → `instrumentation.edge.ts` (stub, sem efeito). |

## §9. Sessão e cookies

`apps/web/lib/sessao.ts`:

| Cookie | `httpOnly` | Para que serve |
|---|---|---|
| `access_token` | sim | Vai em `Authorization: Bearer` de todo request. Vive 15 min (TTL da API). |
| `refresh_token` | sim | Só renova o access. **Não abre porta nenhuma**: `exigirSessao()` olha exclusivamente o access. |
| `tenant_id` | **não** | A empresa em que a sessão age. Legível pelo JS de propósito — não é segredo, e um cookie `httpOnly` obrigaria toda troca de empresa a passar por Server Action. |

Atributos: `sameSite: 'lax'`, `path: '/'`, `secure` só em produção, e **sem
`maxAge`** — são cookies de sessão, então fechar o browser encerra a sessão.

> ⚠️ `cookies()` só **escreve** em Server Action ou Route Handler. Ler é
> permitido em qualquer lugar do servidor. No Next 15 `cookies()` é assíncrono.

## §10. Cliente HTTP

`apps/web/lib/api-client.ts` — o único caminho do web até a API:

- **Base URL**: `baseUrlDaApi()` — `process.env.API_BASE_URL ?? 'http://localhost:3000/api/v1'`,
  lida no momento do uso (e não no import: o `next build` do e2e injeta a
  variável no ambiente do build, e a página da listagem é `force-dynamic`).
- **Headers**: `authorization: Bearer <token>` (só quando há token),
  `x-tenant-id` (só quando há empresa — string vazia viraria `400`
  `INVALID_TENANT`), e `content-type: application/json` **só quando há corpo**
  (o Fastify recusa `DELETE` sem corpo que declare JSON).
- **Timeout**: 10 s por padrão, sobrescrevível por request (`init.timeoutMs`),
  via `AbortController`.
- **Erros**: `ApiError` carrega o Problem Details RFC 7807 (`code`, `status`,
  `errors[]`, `traceId`); `ApiTimeoutError` distingue "tempo esgotado" de
  "erro genérico". Corpo de erro que não é JSON vira um Problem Details
  sintético com `code: 'UNKNOWN'`.
- **Resposta vazia** (`204`) devolve `undefined` — não faz parse.

## §11. Como reproduzir as contagens

```bash
# 16 rotas do App Router (15 páginas + 1 route handler)
find apps/web/app -name 'page.tsx' -o -name 'route.ts' | wc -l

# 15 páginas — as rotas do catálogo (o route handler é o /api/health)
find apps/web/app -name 'page.tsx' | wc -l

# 5 Server Actions em arquivo com 'use server' no topo
grep -rlE "^'use server';[[:space:]]*$" apps/web/app --include=actions.ts | wc -l

# 5 Server Actions inline (dentro de page.tsx)
grep -rhE "^[[:space:]]*'use server';[[:space:]]*$" apps/web/app --include=page.tsx | wc -l

# 10 Server Actions no total (5 em arquivo + 5 inline)
{ grep -rlE "^'use server';[[:space:]]*$" apps/web/app --include=actions.ts | wc -l; \
  grep -rhE "^[[:space:]]*'use server';[[:space:]]*$" apps/web/app --include=page.tsx | wc -l; \
  } | awk '{s+=$1} END {print s}'

# 7 Client Components (fora de specs)
grep -rl "^'use client'" apps/web --include=*.tsx --include=*.ts | grep -v '\.spec\.' | wc -l
```

> ⚠️ As duas contagens de Server Action ancoram a diretiva na **linha inteira**
> (`…;$`), e não numa substring solta. `apps/web/app/admin/flags/page.tsx`
> menciona `'use server'` num **comentário** (linha 32, sobre o build que
> passou com a diretiva ausente) — um `grep "'use server'"` sem âncora conta
> esse comentário e devolve **6**, não 5.

## §12. Ver mais

- Contrato entre web e api: [`packages/shared-types/README.md`](../../packages/shared-types/README.md)
- Referência HTTP da API: [`docs/api/`](../api/)
- Runbook (como subir o ambiente): [`docs/como-rodar.md`](../como-rodar.md)
- Versões das stacks: [`docs/STACK.md`](../STACK.md)
- Convenção de documentação: [`.agents/specs/conventions/documentacao.md`](../../.agents/specs/conventions/documentacao.md)
