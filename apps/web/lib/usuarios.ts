// apps/web/lib/usuarios.ts
//
// pt-BR: a LISTA de pessoas no escopo da SESSÃO — o `GET /users` que
// `/admin/users` já consome, e que o drill-down de `/admin/profiles` lê para
// dizer QUEM tem cada perfil.
//
// ⚠️ O DONO deste arquivo é este arquivo: `/admin/users` e `/admin/profiles`
// leem a MESMA lista, e duas cópias do mesmo pedido divergem com o tempo (uma
// passa a filtrar, a outra não — e a tela passa a discordar de si mesma).
//
// ⚠️ O `perfilEfetivoNoEscopo` é o perfil DA PESSOA NO ESCOPO — a membership
// da empresa, ou o perfil global no bucket de sistema. É o MESMO campo que a
// coluna "Perfil atual" de `/admin/users` mostra, e comparar por ele é o que
// faz as DUAS telas concordarem.
//
// ⚠️ O `getTenant` é o da EMPRESA da sessão, e é o que dá o escopo: sem ele a
// API responde no bucket de SISTEMA, e a lista atravessa empresas. A chamada
// é a mesma de `/admin/users` — a client que faz a chamada é uma decisão de
// escopo, e ela mora aqui.
//
// ⚠️ O ESCOPO DESTE DONO É A LISTA DAS TELAS ADMIN, no limite MÁXIMO (100).
// A listagem de `/users` (a tela do inventário do sistema) é OUTRO recorte —
// limite 20, e um tratamento de 401 próprio (ela é alcançável por quem não é
// admin e por isso distingue "sessão expirada" de "falha de leitura") — e ela
// NÃO é dona deste arquivo. Duas telas que mostram a MESMA página da API
// com o MESMO escopo é que não podem ter duas donas.

import { ApiClient, baseUrlDaApi } from './api-client';
import { exigirSessao, lerTenant } from './sessao';
import type { UserOutputDto, UsersPageDto } from '@projeto/shared-types';

/**
 * O tamanho da página — e o MESMO teto da API (`LIMITE_MAXIMO`,
 * `user-repository.port.ts`).
 *
 * ⚠️ 100 é o MÁXIMO que a API aceita, e é o que a página pede. Uma empresa
 * com mais gente tem as próximas páginas atrás do `nextCursor` — e a tela
 * DIZ que a lista está truncada (em vez de fingir que viu todo mundo).
 */
export const LIMITE_DE_USUARIOS = 100;

export interface PaginaDeUsuarios {
  /** As pessoas da página — e só elas. */
  usuarios: UserOutputDto[];
  /**
   * A API tem MAIS páginas (o `nextCursor` veio).
   *
   * ⚠️ `true` é o estado que impede a mentira do "N pessoas": sem este sinal
   * a tela diria quantas pessoas VIU, e o leitor entenderia que viu todas.
   */
  truncada: boolean;
  /**
   * O BUCKET em que a lista foi lida.
   *
   * ⚠️ O bucket decide o que a lista CONSEGUE dizer: no bucket de EMPRESA a
   * lista é dos membros da empresa e o perfil efetivo de cada um é o da
   * MEMBERSHIP; no bucket de SISTEMA a lista é da base inteira e o perfil
   * efetivo de cada um é o perfil GLOBAL — e o perfil de uma empresa NÃO é
   * alcançável por lá. Quem mostra a lista na tela precisa do sinal para não
   * afirmar "ninguém tem este perfil" quando a resposta é "essa lista não
   * alcança as pessoas de uma empresa".
   */
  escopo: EscopoDaLista;
}

/**
 * O bucket da listagem — `empresa` (há `tenant_id` na sessão) ou `sistema`
 * (não há, e a lista é da base inteira).
 */
export type EscopoDaLista = 'empresa' | 'sistema';

/**
 * Uma página de pessoas do escopo da sessão.
 *
 * ⚠️ O `nextCursor` é lido e NÃO seguido: a tela mostra uma página e diz
 * quando a lista é parcial. Paginar a listagem inteira é o atalho declarado
 * de `/admin/users` também — e as DUAS telas mostram o mesmo recorte, para
 * não discordarem.
 */
export async function listarUsuarios(): Promise<PaginaDeUsuarios> {
  const accessToken = await exigirSessao();
  const tenantId = await lerTenant();
  const client = new ApiClient({
    baseUrl: baseUrlDaApi(),
    getToken: () => accessToken,
    getTenant: () => tenantId,
  });
  const pagina = await client.get<UsersPageDto>(`/users?limit=${LIMITE_DE_USUARIOS}`);
  return {
    usuarios: pagina.users,
    truncada: pagina.nextCursor !== null,
    // ⚠️ O bucket é o da EMPRESA quando há `tenant_id` na sessão, e o de
    // SISTEMA quando não há. E o bucket decide o alcance do perfil efetivo: no
    // de SISTEMA a lista é a base inteira e o perfil efetivo de cada pessoa é
    // o perfil GLOBAL — o perfil de uma EMPRESA (que vive na membership) não é
    // alcançável por essa lista.
    escopo: tenantId === null ? 'sistema' : 'empresa',
  };
}

/**
 * As pessoas cujo perfil EFETIVO no escopo é o perfil dado.
 *
 * ⚠️ O perfil efetivo é o DA PESSOA NO ESCOPO, e não o `profileId` global
 * (que é `null` para toda conta criada pelo produto). Comparar pelo global
 * deixaria a lista de "/admin/users" e a de "/admin/profiles" discordando —
 * e o `profileId` é justamente o campo que a ação de atribuir NÃO usa.
 *
 * ⚠️ `undefined` (a projeção não pedida) e `null` (sem perfil) são os MESMOS
 * estado aqui: ninguém com esse perfil. Nenhum dos dois casa com um id de
 * perfil, e é isso que a lista precisa.
 *
 * ⚠️ O RESULTADO É RELATIVO À PÁGINA que entrou: quem chama tem de dizer
 * isso na tela (o sinal é o `truncada` da `PaginaDeUsuarios`, ao lado) — um
 * "12 pessoas" sem essa ressalva afirma um total que a tela não mediu.
 */
export function usuariosDoPerfil(
  usuarios: readonly UserOutputDto[],
  perfilId: string,
): UserOutputDto[] {
  return usuarios.filter((u) => u.perfilEfetivoNoEscopo === perfilId);
}
