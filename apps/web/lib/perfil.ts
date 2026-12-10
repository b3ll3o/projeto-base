// apps/web/lib/perfil.ts
//
// pt-BR (#93.1 — RBAC, 2026-10-16): cliente da API de profiles
// (server-side). Usado por:
//   - layout/sidebar condicional (`isAdmin`)
//   - páginas admin (`/admin/profiles`, `/admin/users`)
//   - `/me/profile`
//
// Segue o mesmo padrão de `api-client.ts` (server-side, tokens via
// `getToken` seam).
//
// pt-BR (#97): este arquivo deixou de chamar rotas que não existem. Não há
// `GET /admin/profiles/:id/authorizations`, não há `PUT .../authorizations`
// e não há `DELETE /admin/users/:id/profile` — as três davam 404 em tempo
// de execução com a suíte verde. O `:id` de tudo aqui é UUID; o slug que o
// admin digita na URL entra só por `obterPerfilPorSlug`, que o resolve
// antes de chamar a API. A página de detalhe chama `obterPerfil` direto
// quando o segmento da URL é um UUID — é o que a lista aponta, porque o
// slug se repete entre empresas.

import { cache } from 'react';
import { ApiClient, ApiError, baseUrlDaApi } from './api-client';
import { exigirSessao, lerTenant, lerTokens } from './sessao';
import type {
  AssignProfileInputDto,
  CreateProfileInputDto,
  MeProfileDto,
  ProfileDetail,
  ProfileSummary,
  UpdateProfileInputDto,
} from '@projeto/shared-types';

async function getClient(): Promise<ApiClient> {
  const accessToken = await exigirSessao();
  const tenantId = await lerTenant();
  return new ApiClient({
    baseUrl: baseUrlDaApi(),
    getToken: () => accessToken,
    // pt-BR (Fase 3): `/me/profile` é por empresa — sem o header a API
    // responde no bucket `null` e o perfil mostrado é sempre o global.
    getTenant: () => tenantId,
  });
}

/**
 * Versão tolerante: NÃO chama `exigirSessao()` (que redireciona) — em vez
 * disso lê os cookies direto. Se não há token, devolve `null` em vez de jogar
 * `NEXT_REDIRECT`. Serve para componentes que não devem forçar login só por
 * estarem no layout (ex.: Sidebar) — o login de verdade é responsabilidade
 * da página, não o chrome.
 *
 * ⚠️ Este cliente é o da EMPRESA da sessão: o `getTenant` devolve a empresa
 * escolhida, e o `/me/profile` responde no bucket dela. O bucket GLOBAL — o
 * que `obterMeuPerfilGlobal` precisa — é o `clientDoToken`, abaixo.
 */
async function getClientOpcional(): Promise<ApiClient | null> {
  const { accessToken } = await lerTokens();
  if (accessToken === null) return null;
  const tenantId = await lerTenant();
  return new ApiClient({
    baseUrl: baseUrlDaApi(),
    getToken: () => accessToken,
    getTenant: () => tenantId,
  });
}

/**
 * O cliente com um token JÁ CONHECIDO, no bucket GLOBAL.
 *
 * pt-BR (onboarding de empresa, 2026-10-21): existe para o LOGIN, que tem o
 * token na mão e ainda não tem cookie. O `getTenant` devolve `null` — e o
 * `ApiClient` só manda o header quando o valor existe (`api-client.ts:66-67`),
 * então o `/me/profile` responde no bucket global, que é o que a função
 * promete.
 */
function clientDoToken(accessToken: string): ApiClient {
  return new ApiClient({
    baseUrl: baseUrlDaApi(),
    getToken: () => accessToken,
    getTenant: () => null,
  });
}

/**
 * Perfil do ator no tenant da sessão.
 *
 * pt-BR (#107, 2026-10-18): o `catch` deixou de ser `catch {}`.
 *
 * Antes, 401, 403, 5xx, timeout e rede caída devolviam o MESMO `null` do
 * "não sou admin". As quatro telas `/admin/*` leem `null` como veredito
 * (`me === null || me.isAdmin !== true` → "Esta página exige perfil de
 * administrador"), então uma administradora legítima com a API caída recebia
 * uma tela afirmando o contrário — e um 403 real recebia a mesma.
 *
 * O que muda aqui é o que NÃO é dissolvido:
 *
 * - **sem sessão** (não há token) → `null`. Não é erro: é ausência de sessão.
 * - **401** → `null`. Token expirado (15 min) é o mesmo estado observável de
 *   "não autenticado" para quem só tem o token em cookie. Propagar aqui
 *   transformaria "saiu do login" em erro de página.
 * - **403 e todo o resto** → propaga. A decisão é de quem chamou: redirecionar,
 *   dizer "acesso restrito" ou oferecer retry são três respostas diferentes
 *   para três causas diferentes, e nenhuma delas é `null`.
 *
 * ⚠️ Quem chama decide o que fazer com a propagação, e os dois chamadores
 * decidem diferente — de propósito:
 *
 *   - o guard de `/admin/*` (`app/admin/guard-admin.tsx`) DISTINGUE os casos,
 *     porque é quem tem o que fazer com a diferença;
 *   - o `Sidebar` ENGOLE, porque é chrome: ele é renderizado pelo layout de
 *     todas as telas, e uma exceção ali derruba páginas que não têm nada a ver
 *     com perfil (MEDIDO: sem o `catch` dele, os e2e F1 e F5 caíram).
 *
 * O padrão de 401 já existia no repo em `app/users/page.tsx`
 * (`err instanceof ApiError && err.status === 401` → `redirect('/login')`); o
 * que faltava era este arquivo parando de esconder o resto.
 */
export async function obterMeuPerfil(): Promise<MeProfileDto | null> {
  // `getClientOpcional()` devolve `null` (não lança) quando não há token, e
  // propaga se a leitura do cookie falhar — que é infraestrutura, não sessão
  // ausente. Por isso não há `try` em volta: um catch que só relança seria
  // `no-useless-catch`, e o comportamento seria idêntico sem ele.
  const client = await getClientOpcional();
  if (client === null) return null;

  try {
    return await client.get<MeProfileDto>('/me/profile');
  } catch (erro) {
    if (erro instanceof ApiError && erro.status === 401) return null;
    throw erro;
  }
}

/**
 * O MESMO perfil, lido no bucket GLOBAL — o que a tela de feature flags
 * precisa, e o que `obterMeuPerfil` **não** devolve.
 *
 * Por que existe (achado A, revisão adversarial 2026-10-18): os dois `isAdmin`
 * não são a mesma pessoa. O da empresa é o perfil de GERENTE (todo gerente de empresa
 * nova nasce com `isAdmin: true`, `prisma-tenant-onboarding.repository.ts:202`);
 * o global é o do bucket de sistema. D2 exige o **global**
 * (`ehAdministradorDeSistema`: `tenantId === null && isAdmin`). Autorizar por
 * `obterMeuPerfil` usava um sinal que a API não usa — e, com `X-Tenant-Id` no
 * cookie, o próprio pedido levava 403 `TENANT_MEMBERSHIP_REQUIRED` antes de
 * chegar lá.
 *
 * ⚠️ O token pode chegar por PARÂMETRO (onboarding de empresa, 2026-10-21).
 * Quem chama é o LOGIN, que acabou de RECEBER o token da API e ainda não tem
 * cookie nenhum — depender do store do Next devolver um cookie recém-escrito
 * é a mesma fragilidade que `lib/empresas.ts` documenta. Sem o parâmetro, o
 * comportamento é o de sempre: o token vem do cookie.
 *
 * ⚠️ A leitura é MEMOIZADA por requisição (`lerPerfilGlobal`, abaixo): o
 * `Sidebar`, o guard e a página leem o MESMO perfil, e sem o memo seriam
 * DUAS requisições HTTP de verdade — o dedupe automático do Next não cola
 * porque o `ApiClient` sempre manda `signal`.
 */
export async function obterMeuPerfilGlobal(accessToken?: string): Promise<MeProfileDto | null> {
  if (accessToken !== undefined) return lerPerfilGlobal(accessToken);
  // ⚠️ Sem token no PARAMETRO, o token vem do COOKIE — e é o mesmo cookie que
  // o `Sidebar` e a página leem, então o memo abaixo é o MESMO para as três
  // leituras. Sem esta linha, cada chamada sem token montaria um client
  // diferente e o memo não bateria.
  const { accessToken: doCookie } = await lerTokens();
  if (doCookie === null) return null;
  return lerPerfilGlobal(doCookie);
}

/**
 * A MESMA leitura, MEMOIZADA por requisição.
 *
 * ⚠️ O memo é do REACT (`cache`), e não o dedupe automático do Next: o
 * dedupe do Next 15 é opt-out quando a requisição leva `signal`, e o
 * `ApiClient` SEMPRE manda um (`api-client.ts:120-129`). MEDIDO 2026-11-17 em
 * `next/dist/server/lib/dedupe-fetch.js`: *"If we're passed a signal, then we
 * assume that someone else controls the lifetime of this object and opts out
 * of caching"*.
 *
 * Por que isso importa: o `Sidebar` (o layout, em TODAS as telas) e a página
 * leem o MESMO perfil global — mesma URL, mesmo token, nenhum `X-Tenant-Id` —
 * e sem o memo são DUAS requisições HTTP de verdade.
 *
 * A CHAVE é o token: `cache` chaveia primitivos por VALOR, e o token do cookie
 * é o mesmo em todas as leituras da requisição. O escopo do memo é a
 * REQUISIÇÃO (o React cria um cache por render), então o perfil de uma pessoa
 * nunca é servido a outra.
 */
const lerPerfilGlobal = cache(async (accessToken: string): Promise<MeProfileDto | null> => {
  const client = clientDoToken(accessToken);

  try {
    return await client.get<MeProfileDto>('/me/profile');
  } catch (erro) {
    // A MESMA política de `obterMeuPerfil` — e é a do #107, não a que existia
    // quando esta função nasceu. Só o 401 vira `null`; 403, 5xx, timeout e rede
    // sobem. O `catch { return null }` original jurava a mesma política e
    // mentia depois do #108: a tela de flags lê `null` como veredito
    // (`me === null || me.isAdmin !== true` → "acesso restrito"), então uma
    // administradora do SISTEMA com a API fora do ar recebia a tela afirmando
    // o contrário — o defeito que o #107 existe para matar, reintroduzido por
    // um merge. O que sobe aqui é tratado por `app/error.tsx`.
    if (erro instanceof ApiError && erro.status === 401) return null;
    throw erro;
  }
});

/**
 * O rótulo da dona de um perfil — o que a tela mostra no lugar do nome cru.
 *
 * Não-falsificável: o nome da empresa é texto livre, e uma empresa chamada
 * "Sistema" não pode virar o bucket global. `tenantName` nulo com `tenantId`
 * preenchido (empresa não legível na sessão) mostra o id.
 */
export function rotuloDaEmpresa(tenantId: string | null, tenantName: string | null): string {
  return tenantId === null ? 'Sistema (global)' : `Empresa: ${tenantName ?? tenantId}`;
}

/** Os perfis de uma empresa (ou do sistema) na lista. */
export interface GrupoDePerfis {
  /** A empresa dona — `null` = perfis de SISTEMA. */
  tenantId: string | null;
  titulo: string;
  perfis: ProfileSummary[];
}

/**
 * Agrupa a lista por empresa: o admin de SISTEMA vê os perfis de TODAS, e
 * toda empresa nasce com os mesmos três ("Gerente", "Coordenador",
 * "Funcionário") — sem o grupo, N cards iguais sem dizer de quem são.
 *
 * O sistema vem primeiro (é o bucket da sessão de quem administra a
 * plataforma) e as empresas seguem por nome. A chave é o `tenantId`, não o
 * nome: duas empresas chamadas "ACME" são duas empresas — e quando os nomes
 * colidem, o id entra no título para as duas não virarem seções idênticas.
 *
 * shortcut: `tenantName` nulo com `tenantId` preenchido (a empresa não é
 * legível na sessão) mostra o id como título da seção; hoje inalcançável nas
 * duas leituras, porque a policy deixa a sessão de sistema ler todas as
 * empresas e a de empresa só a si mesma.
 */
export function agruparPerfisPorEmpresa(perfis: readonly ProfileSummary[]): GrupoDePerfis[] {
  const grupos = new Map<string | null, GrupoDePerfis>();
  for (const perfil of perfis) {
    const chave = perfil.tenantId;
    const grupo = grupos.get(chave) ?? {
      tenantId: perfil.tenantId,
      titulo: rotuloDaEmpresa(perfil.tenantId, perfil.tenantName),
      perfis: [],
    };
    grupo.perfis.push(perfil);
    grupos.set(chave, grupo);
  }
  const ordenados = [...grupos.values()].sort((a, b) => {
    if (a.tenantId === null) return b.tenantId === null ? 0 : -1;
    if (b.tenantId === null) return 1;
    return a.titulo.localeCompare(b.titulo, 'pt-BR') || a.tenantId.localeCompare(b.tenantId);
  });
  // O sufixo pode CRIAR uma colisão (uma empresa chamada literalmente
  // "ACME (<id>)"), então ela é recalculada. Cada grupo é sufixado no máximo
  // uma vez, e dois títulos que terminam no próprio id nunca são iguais: o
  // laço acaba, e acaba sem título repetido.
  const comSufixo = new Set<string>();
  for (;;) {
    const repetidos = new Set(
      ordenados.map((g) => g.titulo).filter((t, i, todos) => todos.indexOf(t) !== i),
    );
    if (repetidos.size === 0) break;
    for (const grupo of ordenados) {
      if (
        grupo.tenantId !== null &&
        repetidos.has(grupo.titulo) &&
        !comSufixo.has(grupo.tenantId)
      ) {
        grupo.titulo = `${grupo.titulo} (${grupo.tenantId})`;
        comSufixo.add(grupo.tenantId);
      }
    }
  }
  return ordenados;
}

/** A lista de perfis da sessão. */
export async function listarPerfis(): Promise<ProfileSummary[]> {
  const client = await getClient();
  return client.get<ProfileSummary[]>('/admin/profiles');
}

/** Detalhe por UUID. `id` NÃO é slug — a API faz `findById`. */
export async function obterPerfil(id: string): Promise<ProfileDetail> {
  const client = await getClient();
  return client.get<ProfileDetail>(`/admin/profiles/${id}`);
}

/**
 * O perfil que a referência aponta: o ID, ou o slug quando ele é de UM perfil
 * só.
 *
 * Mais de um perfil com o mesmo slug é AMBÍGUO, e não "o primeiro": o slug se
 * repete entre empresas e a lista do admin de SISTEMA traz todas. Pegar o
 * primeiro abriria o perfil de uma empresa arbitrária com os formulários de
 * escrita prontos.
 */
export function resolverPerfilNaLista(
  perfis: readonly ProfileSummary[],
  referencia: string,
): ProfileSummary | undefined {
  const porId = perfis.find((p) => p.id === referencia);
  if (porId !== undefined) return porId;
  const porSlug = perfis.filter((p) => p.slug === referencia);
  return porSlug.length === 1 ? porSlug[0] : undefined;
}

/**
 * Resolve o slug da URL (`/admin/profiles/[slug]`) no UUID que a API exige.
 * Devolve `null` se o slug não existir — a página traduz para `notFound()`.
 *
 * `null` e não `throw`: o "não existe" é uma resposta legítima desta função,
 * e a página é quem decide virar 404. Um `Error` puro escapava de qualquer
 * `catch` que procurasse `ApiError`, e o 404 virava 500.
 *
 * `null` também quando o slug é de MAIS de um perfil (o slug se repete entre
 * empresas): a página escolhe pelo ID.
 *
 * Devolve também a DONA — o item da lista que o resolveu, com `tenantId` e
 * `tenantName`. O `ProfileDetail` não traz empresa, e a tela de detalhe diz
 * de qual empresa é o perfil; a lista é lida UMA vez por render.
 */
export async function obterPerfilPorSlug(slug: string): Promise<PerfilComDona | null> {
  const dona = resolverPerfilNaLista(await listarPerfis(), slug);
  if (dona === undefined) return null;
  return { profile: await obterPerfil(dona.id), dona };
}

/** O perfil e a empresa dona dele. */
export interface PerfilComDona {
  profile: ProfileDetail;
  dona: ProfileSummary;
}

/**
 * Catálogo completo de permissões, para o dropdown do admin.
 *
 * shortcut: sem `catch` aqui — a página de detalhe faz
 * `Promise.all([obterPerfilPorSlug(), listarPermissoes()])`, então um slug
 * inexistente (404)races com o catálogo e o `notFound()` não é alcançado: o
 * usuário vê 500 em vez de 404. Não alcançável hoje porque a API rejeita quem
 * não tem `admin.manage-profiles` ANTES de resolver o slug. Quando o catálogo
 * virar editável fora do admin, trocar por `Promise.allSettled`.
 */
export async function listarPermissoes(): Promise<string[]> {
  const client = await getClient();
  return client.get<string[]>('/admin/permissions');
}

export async function criarPerfil(input: CreateProfileInputDto): Promise<ProfileDetail> {
  const client = await getClient();
  return client.post<ProfileDetail>('/admin/profiles', input);
}

export async function atualizarPerfil(
  id: string,
  input: UpdateProfileInputDto,
): Promise<ProfileDetail> {
  const client = await getClient();
  return client.patch<ProfileDetail>(`/admin/profiles/${id}`, input);
}

export async function deletarPerfil(id: string): Promise<void> {
  const client = await getClient();
  await client.delete(`/admin/profiles/${id}`);
}

export async function atribuirPermissao(id: string, permissionKey: string): Promise<ProfileDetail> {
  const client = await getClient();
  return client.post<ProfileDetail>(`/admin/profiles/${id}/authorizations`, {
    permissionKey,
  });
}

export async function revogarPermissao(id: string, permissionKey: string): Promise<void> {
  const client = await getClient();
  await client.delete(`/admin/profiles/${id}/authorizations/${permissionKey}`);
}

export function diffPermissoes(
  atuais: readonly string[],
  desejadas: readonly string[],
): { remover: string[]; adicionar: string[] } {
  const atuaisSet = new Set(atuais);
  const desejadasSet = new Set(desejadas);
  return {
    remover: [...atuaisSet].filter((k) => !desejadasSet.has(k)),
    adicionar: [...desejadasSet].filter((k) => !atuaisSet.has(k)),
  };
}

/**
 * Aplica o conjunto desejado de permissões. A API não tem sync atômico, então
 * isto é um diff de chamadas — e o ORDEM é deliberado:
 *
 * pt-BR (#97): revoga ANTES de conceder. Se a concessão falhar no meio, o
 * perfil fica com MENOS privilégio do que o admin pediu, nunca com um
 * privilégio a mais. O inverso (conceder primeiro) deixaria um perfil mais
 * permissivo do que a tela mostra.
 *
 * Falha não é engolida: propaga para a Server Action, que não revalida a
 * página. O que isso garante é o que existe hoje sem `error.tsx` no app: o
 * erro SOBE em vez de a tela recarregar com um "salvo" falso sobre um estado
 * parcial. O usuário vê a página de erro genérica do Next — não a mensagem de
 * domínio.
 */
export async function trocarPermissoes(
  id: string,
  atuais: readonly string[],
  desejadas: readonly string[],
): Promise<void> {
  // shortcut: `atuais` é o snapshot do RENDER, não o estado corrente — dois
  // admins salvando a mesma tela se sobrescrevem em silêncio. Não alcançável
  // hoje porque a API valida a chave de cada chamada na escrita (permissão
  // inexistente / já atribuída é recusada), o que limita o estrago ao diff
  // visual. Quando a API ganhar sync atômico com ETag/If-Match, o baseline
  // passa a ser lido do servidor em `trocarPermissoes` em vez de vir da tela.
  const { remover, adicionar } = diffPermissoes(atuais, desejadas);
  for (const key of remover) {
    await revogarPermissao(id, key);
  }
  for (const key of adicionar) {
    await atribuirPermissao(id, key);
  }
}

/** O que o admin escolheu no `<select>` deve resultar em qual chamada. */
export type DecisaoAtribuicaoPerfil =
  { tipo: 'sem-mudanca' } | { tipo: 'atribuir'; profileId: string } | { tipo: 'remover' };

/**
 * Traduz (selecionado, atual) na chamada — ou em nada.
 *
 * pt-BR (#97, M3): a decisão é fail-safe para o lado seguro. Selecionar a
 * opção vazia só REMOVE quando o usuário de fato tem perfil e escolheu a
 * vazia; sem perfil atual, a opção vazia é o estado que já estava lá e não
 * gera PUT. O inverso — tratar a opção vazia como "sempre limpar" — fazia
 * `Salvar` sem tocar em nada apagar o perfil de quem já estava sem perfil
 * (e apagar o de quem tinha, se o `defaultValue` do `<select>` não batesse).
 */
export function decidirAtribuicaoPerfil({
  selecionado,
  atual,
}: {
  selecionado: string;
  atual: string | null;
}): DecisaoAtribuicaoPerfil {
  // `null` e `''` são o MESMO estado ("sem perfil"); comparar direto faria
  // "sem perfil + nada escolhido" parecer mudança.
  if (selecionado === (atual ?? '')) return { tipo: 'sem-mudanca' };
  if (selecionado === '') return { tipo: 'remover' };
  return { tipo: 'atribuir', profileId: selecionado };
}

/** `profileId: null` limpa o perfil do usuário — é o mesmo PUT, não um DELETE. */
export async function atribuirPerfil(userId: string, profileId: string | null): Promise<void> {
  const client = await getClient();
  const body: AssignProfileInputDto = { profileId };
  await client.put(`/admin/users/${userId}/profile`, body);
}
