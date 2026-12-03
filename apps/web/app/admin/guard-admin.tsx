// apps/web/app/admin/guard-admin.tsx
//
// pt-BR (#107, 2026-10-18): o guard de `/admin/*`.
//
// Antes, as quatro telas admin faziam isto inline:
//
//   const me = await obterMeuPerfil();
//   if (me === null || me.isAdmin !== true) return <AcessoRestrito/>;
//   …resto da página
//
// e `obterMeuPerfil()` devolvia `null` para 401, 403, 5xx, timeout e rede
// caída. O `null` chegava ao `if` e virava a MESMA tela — "Esta página exige
// perfil de administrador" — para cinco causas que não têm nada entre si. A
// administradora legítima que abriu a página com a API caída lia uma tela
// afirmando que ela não era administradora.
//
// Este arquivo é o conserto, e é compartilhado de propósito: quatro cópias do
// mesmo `if` são quatro lugares para o defeito voltar. O que ele faz:
//
//   - **sem sessão / 401** → `redirect('/login')`. É o estado que o login
//     resolve; a resposta certa é uma tela que leva a pessoa até lá.
//   - **403** → "Acesso restrito". Ela é administradora e não tem a
//     permissão — o veredito da página é sobre a conta, e é verdadeiro.
//   - **5xx / timeout / rede** → erro de serviço com orientação a recarregar.
//     Um botão de retry, não uma negativa de acesso.
//
// Os três são respostas diferentes para três causas diferentes. O padrão de
// 401 já existia no repo em `app/users/page.tsx`; aqui ele vira o padrão das
// telas admin.
//
// ⚠️ A MESMA TABELA, para a LEITURA, é `telaDaFalhaDeLeitura` (este arquivo):
// as telas que leem o inventário (`/admin/tenancy`, `/users/[id]`,
// `/empresa/[id]`) têm a mesma distinção — 401 é sessão expirada, 403 é a API
// recusando o ator, e o resto é serviço fora — e o `catch` nu delas tratava
// as TRÊS como "serviço indisponível". O dono é um só, e a tabela é uma só.

import type * as React from 'react';
import { redirect } from 'next/navigation';
import { CabecalhoPagina } from '@/components/ui/cabecalho-pagina';
import { Container } from '@/components/ui/container';
import { ApiError, ApiTimeoutError } from '../../lib/api-client';
import { obterMeuPerfil, obterMeuPerfilGlobal } from '../../lib/perfil';
import type { MeProfileDto } from '@projeto/shared-types';
import { CLASSES_BOTAO_SECUNDARIO } from '@/components/ui/botao';

/**
 * Tela de serviço indisponível — com retry, que é o que a pessoa pode fazer.
 *
 * ⚠️ EXPORTADA porque `/me/profile` precisa da mesma (achado 3). Duas cópias
 * do mesmo texto divergem sozinhas: foi assim que a segunda nasceu do
 * conserto da primeira.
 */
export function ServicoIndisponivel(): React.JSX.Element {
  return (
    <Container>
      <CabecalhoPagina
        titulo="Serviço indisponível"
        descricao="Não foi possível falar com a API agora. Isto não é sobre o seu perfil — recarregue em instantes."
      />
      {/* pt-BR: `<a href="">` e não o `Botao` — este é o ÚNICO lugar do app
          que recarrega a página inteira em vez de navegar. O `Botao` com
          `href` é um link do Next (navegação do cliente), e o que esta tela
          quer é reexecutar a leitura que falhou. */}
      <a href="" className={`${CLASSES_BOTAO_SECUNDARIO} mt-4`}>
        Tentar de novo
      </a>
    </Container>
  );
}

/** Negativa de acesso — a pessoa não tem o que precisa. Aqui é verdade. */
export function AcessoRestrito(): React.JSX.Element {
  return (
    <Container>
      <CabecalhoPagina
        titulo="Acesso restrito"
        descricao="Esta página exige perfil de administrador."
      />
    </Container>
  );
}

/**
 * A TELA de uma leitura que falhou — a MESMA tabela 401/403/5xx do guard.
 *
 * ⚠️ Por que isto existe: o `catch` nu de uma tela transformava TODO erro em
 * "Serviço indisponível" — e as duas respostas mais frequentes NÃO são
 * serviço fora:
 *
 *   - **401** → a SESSÃO EXPIROU (o access token vive 15 min). Mandar a
 *     pessoa para o login é a resposta certa; "tente de novo" não conserta
 *     credencial vencida. É a mesma leitura que `app/users/page.tsx` faz da
 *     listagem.
 *   - **403** → a API RECUSOU o ator (D2). "Serviço indisponível" seria a
 *     mentira que este arquivo existe para matar: o serviço está de pé, e o
 *     que falta é a permissão.
 *   - **5xx / timeout / rede** → serviço fora. O retry é o que a pessoa pode
 *     fazer.
 *
 * A tela do 401 é o LOGIN, e ela não é um JSX: `redirect` lança
 * `NEXT_REDIRECT` e sai da função.
 */
export function telaDaFalhaDeLeitura(erro: unknown): React.JSX.Element {
  redirecionarParaLoginSeSessaoExpirada(erro);
  if (erro instanceof ApiError && erro.status === 403) return AcessoRestrito();
  return ServicoIndisponivel();
}

/**
 * A SESSÃO EXPIROU — e a resposta é o LOGIN.
 *
 * ⚠️ É o DONO da decisão "401 numa leitura = credencial vencida = login", e
 * ele existe separado de `telaDaFalhaDeLeitura` por um motivo concreto: há
 * leitura que NÃO pode virar tela INTEIRA. O histórico da pessoa, na tela do
 * detalhe (`app/users/[id]`), é secundário — a falha dele vira um `Alerta`
 * DENTRO da seção, e a pessoa e as empresas continuam na tela. Mas o 401
 * continua sendo 401: "tente de novo" não conserta credencial vencida, e a
 * resposta certa é a tela que leva a pessoa até o login.
 *
 * ⚠️ A função NÃO lança para os outros erros — o 403 e o 5xx seguem a quem
 * chamou, e cada um tem a sua resposta (acesso restrito / serviço fora).
 */
export function redirecionarParaLoginSeSessaoExpirada(erro: unknown): void {
  if (erro instanceof ApiError && erro.status === 401) redirect('/login');
}

/**
 * O discriminante `bloqueio` é `true`/`false` explícito nos DOIS ramos, e não
 * uma chave ausente no ramo do `me`. Com `{ me }` sem `bloqueio`, o TypeScript
 * não estreita a união em `guarda.bloqueio` e a tela não compila — o que é o
 * comportamento desejado: o discriminante tem que ser total.
 */
type Bloqueio = { bloqueio: true; tela: React.JSX.Element };
type Liberado = { bloqueio: false; me: MeProfileDto };

/**
 * Resolve o perfil do ator para uma tela `/admin/*` decidir o que renderizar.
 *
 * ## Por que isto NÃO é `exigirAdmin(): Promise<MeProfileDto>`
 *
 * A primeira versão devolvia o perfil e as telas faziam `await exigirAdmin()`.
 * MEDIDO: isso renderizou o FORMULÁRIO INTEIRO para quem não é admin — os e2e
 * F10/F11/F12 caíram juntos vendo o formulário vazado, e o `as never` usado
 * para calar o compilador foi o que escondeu o erro de tipo. O `await` de uma
 * função que retorna JSX **descarta** o JSX: só executa o efeito colateral e
 * joga o valor fora.
 *
 * Por isso o retorno é o que a página precisa RENDERIZAR, e o tipo é
 * discriminated: `bloqueio: true` nunca convive com `me`. Não há `as never`
 * aqui — o compilador passa a conferir que a tela devolve o que recebeu.
 */
export async function exigirAdmin(): Promise<Bloqueio | Liberado> {
  return avaliarAcesso(obterMeuPerfil);
}

/**
 * O MESMO guard, mas lendo o perfil GLOBAL (`obterMeuPerfilGlobal`).
 *
 * pt-BR (visão de admin, 2026-10-22 — D8): por que o global e não o da
 * empresa. Os DOIS `isAdmin` não são a mesma pessoa: o da empresa é o perfil
 * de DONO — `true` em toda empresa nova (MEDIDO:
 * `apps/api/src/modules/tenancy/domain/perfis-da-empresa.ts:144`, gravado por
 * `prisma-tenant-onboarding.repository.ts:334-342`) — e o global é o do bucket de
 * SISTEMA. D2 exige o global (`ehAdministradorDeSistema`: `tenantId === null &&
 * isAdmin`), e é o que a API olha: autorizar pelo `isAdmin` da empresa
 * mostraria o inventário inteiro para um gerente que a API recusa com 403.
 *
 * A distinção 401 → login / 403 → restrito / 5xx → retry NÃO é reescrita
 * aqui: as DUAS funções caem no mesmo `avaliarAcesso`, e é esse o motivo de
 * ele existir — duas cópias do `if` são dois lugares para o defeito do #107
 * voltar.
 *
 * ⚠️ O `accessToken` é OPCIONAL, e existe para a tela do inventário: ela lê
 * a sessão UMA vez e passa o token para o guard E para a leitura do
 * inventário. Sem ele, a página lia o cookie duas vezes — e a página é
 * `force-dynamic`, então isso valia a cada navegação.
 */
export async function exigirAdminDoSistema(accessToken?: string): Promise<Bloqueio | Liberado> {
  return avaliarAcesso(() => obterMeuPerfilGlobal(accessToken));
}

/**
 * O veredito comum aos DOIS guards: quem é o ator, e o que a tela mostra.
 *
 * `lerPerfil` é a ÚNICA diferença entre eles — e ela fica na ASSINATURA, e
 * não dentro do corpo, para que a tabela 401/403/5xx exista em UM lugar só.
 */
async function avaliarAcesso(
  lerPerfil: () => Promise<MeProfileDto | null>,
): Promise<Bloqueio | Liberado> {
  const veredito = await vereditoDoPerfil(lerPerfil);
  if (veredito.situacao === 'sem-sessao') return redirect('/login');
  if (veredito.situacao === 'fora') return { bloqueio: true, tela: ServicoIndisponivel() };
  if (veredito.situacao === 'negado') return { bloqueio: true, tela: AcessoRestrito() };
  return { bloqueio: false, me: veredito.me };
}

/**
 * O VEREDITO de uma leitura de perfil — a tabela 401/403/5xx em UM lugar só.
 *
 * ⚠️ Por que um veredito e não uma tela: com DOIS buckets (o global e o da
 * empresa), a tela precisa distinguir "não é admin AQUI" de "a API caiu" — e
 * as duas respostas são diferentes. Um guard que devolvesse só a tela
 * trataria a queda do serviço como negativa de acesso, que é a mentira que o
 * #107 existe para matar.
 *
 * - `sem-sessao` — não há token, ou o token expirou (401): a resposta é o
 *   LOGIN.
 * - `negado` — a conta existe e não administra neste bucket (403, ou
 *   `isAdmin !== true`).
 * - `fora` — a API respondeu 5xx, o tempo estourou ou a rede caiu: é retry,
 *   não negativa.
 * - `liberado` — administra neste bucket, e o `me` vem junto (a leitura é
 *   feita UMA vez: reler o perfil seria um pedido HTTP a mais).
 */
type VereditoDoPerfil =
  | { situacao: 'liberado'; me: MeProfileDto }
  | { situacao: 'negado' }
  | { situacao: 'sem-sessao' }
  | { situacao: 'fora' };

async function vereditoDoPerfil(
  lerPerfil: () => Promise<MeProfileDto | null>,
): Promise<VereditoDoPerfil> {
  let me: MeProfileDto | null;
  try {
    me = await lerPerfil();
  } catch (erro) {
    // Rede caída / DNS / conexão recusada não chega como `ApiError`: o fetch
    // falhou antes de haver status. É infraestrutura, não autorização.
    if (erro instanceof ApiTimeoutError || !(erro instanceof ApiError)) {
      return { situacao: 'fora' };
    }
    // ⚠️ (achado 8) NÃO HÁ RAMO 401 AQUI, e não por esquecimento:
    // `obterMeuPerfil` converte 401 em `null` antes de propagar, então o `me ===
    // null` logo abaixo É o tratamento do 401. Um `if (status === 401)` aqui
    // nunca dispararia — e num arquivo cuja razão de existir é a tabela
    // 401 → login / 403 → restrito / 5xx → retry, o único caminho morto é o que
    // a próxima pessoa leria como comportamento documentado.
    if (erro.status === 403) return { situacao: 'negado' };
    // Qualquer outro 4xx/5xx da API: o servidor respondeu, então ele é a
    // fonte. Um 500 é falha do serviço, não negativa da conta.
    return { situacao: 'fora' };
  }

  // `null` aqui só pode ser "sem sessão" ou 401 — as duas são levadas ao login.
  // Um 403 nunca chega: foi tratado acima, como 403.
  if (me === null) return { situacao: 'sem-sessao' };

  return me.isAdmin === true ? { situacao: 'liberado', me } : { situacao: 'negado' };
}

/**
 * O ESCOPO de quem administra — e a tela do detalhe de uma pessoa (`/users/[id]`)
 * tem DOIS: o administrador do SISTEMA e o DONO da empresa.
 *
 * ⚠️ A ORDEM IMPORTA: o bucket GLOBAL é lido PRIMEIRO. Um administrador do
 * sistema que também seja dono de uma empresa continua sendo o do sistema —
 * e o cookie de empresa dele não pode estreitar o escopo (é o que D7 protege
 * do outro lado, na API).
 *
 * ⚠️ E O VEREDITO NÃO É UM BOOLEANO: com dois buckets, "não administra aqui"
 * e "a API caiu" precisam ficar distintos — e o escopo devolvido é o que a
 * tela usa para decidir de que bucket a LEITURA é feita.
 */
export type EscopoDaTela = 'sistema' | 'empresa';

export async function exigirAdminGlobalOuDaEmpresa(
  accessToken?: string,
): Promise<Bloqueio | { bloqueio: false; escopo: EscopoDaTela }> {
  const global = await vereditoDoPerfil(() => obterMeuPerfilGlobal(accessToken));
  if (global.situacao === 'sem-sessao') return redirect('/login');
  if (global.situacao === 'liberado') return { bloqueio: false, escopo: 'sistema' };
  if (global.situacao === 'fora') return { bloqueio: true, tela: ServicoIndisponivel() };

  // O bucket GLOBAL não administra: o ator pode ser o DONO de uma empresa.
  const empresa = await vereditoDoPerfil(obterMeuPerfil);
  if (empresa.situacao === 'sem-sessao') return redirect('/login');
  if (empresa.situacao === 'liberado') return { bloqueio: false, escopo: 'empresa' };
  if (empresa.situacao === 'fora') return { bloqueio: true, tela: ServicoIndisponivel() };

  return { bloqueio: true, tela: AcessoRestrito() };
}
