// apps/web/app/admin/profiles/page.tsx
//
// pt-BR (#93.1 — RBAC, 2026-10-16): lista de perfis (apenas admin).
// Server Component: chama `listarPerfis()`.
//
// pt-BR (#97): esta página checa `isAdmin` no front MESMO com a API como fonte
// da verdade — a checagem é duplicada de propósito. Ela é mais ESTRITA que a da
// API: um ator com `admin.manage-profiles` mas sem `isAdmin` passa pelo guard
// do backend e veria a tela; aqui ele vê "Acesso restrito". Aceitável nesta tela
// porque ela é a navegação de topo do admin — mostrar a lista de perfis para
// quem não tem o bypass de admin seria inconsistente com o resto da tela.
//
// pt-BR (2026-11-30): os perfis VIRARAM CARDS, e o card é a navegação da
// tela — clicar num perfil abre AS PESSOAS que o têm, e clicar numa pessoa
// abre a ficha dela. O estado vive na URL (`?perfil=` e `?usuario=`), e não em
// estado do client.
//
// ⚠️ POR QUE A URL E NÃO UM STATE NO CLIENT: a página é um Server Component
// (nenhum Client Component de navegação existe no app — `docs/web/rotas.md` §7),
// e o link é o que faz o teclado e o leitor de tela funcionarem sem JS. A URL
// também torna a tela COMPARTILHÁVEL: "as pessoas do perfil X" é um endereço,
// e não um estado que se perde no F5.
//
// ⚠️ O DRILL-DOWN NÃO É UMA ROTA NOVA: ele é OUTRO ESTADO DESTA MESMA
// TELA, e o que separa os dois estados é o PARÂMETRO (`?perfil=`), não o
// endereço. Uma rota nova (`/admin/profiles/[slug]/pessoas`) seria um SEGUNDO
// lugar para o mesmo perfil — e o perfil JÁ tem um endereço: o da tela de
// EDITAR (`/admin/profiles/[slug]`, que é outra coisa: permissões e
// metadados). O botão "Editar perfil" leva lá; o card leva às pessoas.
// ⚠️ ESTE ARQUIVO TAMBÉM É O CABEÇALHO DE `/admin/profiles/[slug]`, e é por
// isso que o drill-down não mora lá: um mesmo arquivo não pode ser duas
// telas com guard e leitura diferentes.
//
// ⚠️ A LISTA DE PESSOAS É A PRIMEIRA PÁGINA (100), e a API avisa se há mais
// (`nextCursor`). O atalho é o mesmo de `/admin/users`, e a tela DIZ que a
// lista está truncada — porque um "12 pessoas" sem essas 12 é mentira.
//
// ⚠️ A URL QUE NÃO BATE É DECLARADA, e não calada: um `?usuario=` sem
// `?perfil=` (a ficha não tem a quem se ligar) e um `?perfil=` que não está na
// lista (o perfil foi apagado, o link foi escrito errado, ou é um link antigo
// com slug) caem na grade — e a grade DIZ o que não bateu. Sem isso o link compartilhado
// parecia quebrado, e a pessoa procurava o perfil sem saber que o endereço
// estava errado.
//
// ⚠️ O LINK DA PESSOA LEVA O `#ficha`: a ficha é renderizada ACIMA da lista
// (ela é a resposta do clique, e não um rodapé), e o Next.js não rola a
// tela quando só a QUERY muda. O fragmento é o que rola — sem Client
// Component e sem JS próprio, que o app não tem por decisão. MEDIDO no
// browser (e2e F9, viewport de 300px): com o fragmento, a ficha é alinhada
// no topo da janela; sem ele, ela fica acima da dobra.

import type * as React from 'react';
import { Alerta } from '@/components/ui/alerta';
import { Botao } from '@/components/ui/botao';
import { CabecalhoPagina } from '@/components/ui/cabecalho-pagina';
import { CabecalhoSecao } from '@/components/ui/cabecalho-secao';
import { Card } from '@/components/ui/card';
import { Container } from '@/components/ui/container';
import { EstadoVazio } from '@/components/ui/estado-vazio';
import { LinkTexto } from '@/components/ui/link-texto';
import {
  agruparPerfisPorEmpresa,
  listarPerfis,
  resolverPerfilNaLista,
  rotuloDaEmpresa,
} from '../../../lib/perfil';
import {
  LIMITE_DE_USUARIOS,
  listarUsuarios,
  usuariosDoPerfil,
  type PaginaDeUsuarios,
} from '../../../lib/usuarios';
import { quandoDe } from '../../../lib/datas';
import { exigirAdmin, telaDaFalhaDeLeitura } from '../guard-admin';
import type { ProfileSummary } from '@projeto/shared-types';

export const dynamic = 'force-dynamic';

/**
 * A query da tela — o estado do drill-down.
 *
 * ⚠️ `perfil` é o UUID do perfil (o que a API usa) e `usuario` é o UUID da
 * pessoa. O `perfil` é o ID, e não o slug, porque o slug se REPETE entre
 * empresas (toda empresa nasce com "gerente") e o admin de SISTEMA vê a
 * lista inteira: pelo slug, o card da ACME abriria o perfil da GLOBEX. A
 * página resolve o ID contra a lista de perfis — e um ID que não está na lista
 * volta para a grade: a URL é um ESTADO, e um estado inválido não é um recurso
 * inexistente. Um link antigo traz o slug: ele vale só quando é de UM perfil
 * só na lista (`resolverPerfilNaLista`).
 */
interface PageProps {
  searchParams: Promise<{ perfil?: string | string[]; usuario?: string | string[] }>;
}

/**
 * O primeiro valor ÚTIL de um parâmetro de query — a repetição é um array.
 *
 * ⚠️ VAZIO É O MESMO QUE AUSENTE, e quem decide isso é este dono (os dois
 * parâmetros não repetem a regra): `?perfil=` vazio (link truncado) acusaria
 * "não identifica um perfil" com um valor que não diz nada, e `?usuario=`
 * vazio acusaria "ela trocou de perfil" sobre uma pessoa que o link não
 * nomeia. Só espaço é vazio também (`?perfil=%20` é `" "`, que é truthy), e
 * um parâmetro repetido (`?perfil=&perfil=<id>`) não perde o id que veio
 * depois do vazio.
 */
function primeiro(valor: string | string[] | undefined): string | undefined {
  for (const item of Array.isArray(valor) ? valor : [valor]) {
    const util = item?.trim();
    if (util) return util;
  }
  return undefined;
}

export default async function AdminProfilesPage({
  searchParams,
}: PageProps): Promise<React.JSX.Element> {
  const guarda = await exigirAdmin();
  // `bloqueio: true` e `me` nunca coexistem: o discriminante faz o compilador
  // exigir este return, e foi o que impediu o formulário de vazar para quem não
  // é admin (MEDIDO nos e2e F10/F11/F12 — ver o cabeçalho de guard-admin.tsx).
  if (guarda.bloqueio) return guarda.tela;

  const query = await searchParams;
  // O "vazio é ausente" é do `primeiro` — os dois parâmetros passam por ele.
  const idDoPerfil = primeiro(query.perfil);
  const idDoUsuario = primeiro(query.usuario);

  // ⚠️ A LEITURA DOS PERFIS TEM DONO DE FALHA: 401 é sessão expirada (login),
  // 403 é a API recusando o ator e o resto é serviço fora. Sem o `catch`, um
  // 5xx aqui cai na página de erro genérica do Next — que não distingue as
  // três causas. É o mesmo dono que as telas de inventário usam
  // (`telaDaFalhaDeLeitura`).
  let profiles: ProfileSummary[];
  try {
    profiles = await listarPerfis();
  } catch (erro) {
    return telaDaFalhaDeLeitura(erro);
  }
  const perfil = idDoPerfil === undefined ? undefined : resolverPerfilNaLista(profiles, idDoPerfil);
  // ⚠️ O PERFIL DA URL NÃO ESTÁ NA LISTA — e a tela calava. O link compartilhado
  // apontava para um perfil que foi apagado (ou para um id escrito errado, ou
  // para o slug que a URL usava antes), e a grade aparecia como se nada
  // tivesse acontecido: a pessoa procurava o perfil e não achava, sem saber
  // que o endereço estava errado. É o MESMO caso do `?usuario=` sem
  // `?perfil=` — e a mesma resposta: dizer o que falta. A frase NÃO afirma que
  // o perfil não existe nem que não está na lista: um link antigo traz o slug
  // de um perfil que está na lista — e de vários, quando o slug se repete.
  const perfilDesconhecido = idDoPerfil !== undefined && perfil === undefined;

  // ── Estado 1: a grade de perfis ────────────────────────────────────────────
  //
  // ⚠️ A GRADE É O ESTADO DE REPOUSA, e o perfil escolhido é o estado de
  // drill-down. Os dois são a MESMA tela (mesmo guard, mesma lista de perfis) —
  // por isso o slug inválido cai aqui, e não numa tela de erro.
  if (perfil === undefined) {
    return (
      <Container>
        <CabecalhoPagina titulo="Perfis de acesso" />
        {/* ⚠️ A URL TROUXE O `?usuario=` SEM O `?perfil=` — e sem o perfil a
            ficha não tem a quem se ligar. A tela calava, e o link compartilhado
            parecia quebrado. O aviso diz o que falta. Com `?perfil=` que não
            está na lista, o perfil FOI dito — o aviso do perfil já explica, e
            este afirmaria o que não é. */}
        {/* ⚠️ `Alerta` (e não um `<p>` mudo): os dois são estado derivado de
            FALHA — o link está quebrado — e um `<p>` de nota informativa dava
            a eles o mesmo peso de "esta lista traz as primeiras 100 pessoas".
            O terceiro aviso de link quebrado (o `?usuario=` que não está na
            lista, no drill-down) usa o MESMO `Alerta`. */}
        {idDoUsuario !== undefined && idDoPerfil === undefined ? (
          <Alerta variante="erro" className="mt-4">
            O link aponta para uma pessoa sem dizer o perfil dela — escolha um perfil abaixo para
            abrir a ficha.
          </Alerta>
        ) : null}
        {perfilDesconhecido ? (
          // ⚠️ `wrap-anywhere`: o valor vem da URL e pode ser uma palavra sem
          // espaço — a mesma razão do slug no card.
          <Alerta variante="erro" className="mt-4 wrap-anywhere">
            O link aponta para <code>{idDoPerfil}</code>, que não identifica um perfil desta lista —
            escolha um perfil abaixo.
          </Alerta>
        ) : null}
        <div className="mt-4">
          <Botao href="/admin/profiles/new">+ Novo perfil</Botao>
        </div>
        {profiles.length === 0 ? (
          <div className="mt-6">
            <EstadoVazio
              titulo="Nenhum perfil cadastrado"
              descricao="Crie o primeiro perfil para distribuir permissões."
              acao={
                // ⚠️ O MESMO RÓTULO do botão do topo ("+ Novo perfil"): são
                // a MESMA ação e o MESMO destino, e dois nomes para a mesma
                // coisa fazem a pessoa ler duas vezes para achar a mesma.
                <Botao href="/admin/profiles/new" variante="secundario">
                  + Novo perfil
                </Botao>
              }
            />
          </div>
        ) : (
          // ⚠️ OS PERFIS VÊM AGRUPADOS POR EMPRESA. O admin de SISTEMA vê os
          // perfis de TODAS, e toda empresa nasce com os mesmos três — sem o
          // grupo, a lista é N cards "Gerente" sem dizer de quem são.
          agruparPerfisPorEmpresa(profiles).map((grupo) => (
            <section key={grupo.tenantId ?? 'sistema'} className="mt-6">
              {/* ⚠️ `wrap-anywhere`: o nome da empresa é texto livre sem regra
                  de espaço, e o fallback é um UUID — a 320px uma palavra de
                  100 caracteres transborda a tela (WCAG 1.4.10). */}
              <CabecalhoSecao className="wrap-anywhere">{grupo.titulo}</CabecalhoSecao>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {grupo.perfis.map((p) => (
                  <li key={p.id} className="min-w-0">
                    <Card titulo={p.name} href={`/admin/profiles?perfil=${p.id}`}>
                      {/* ⚠️ O SLUG É METADADO (o identificador legível) — e é a
                          tinta secundária. Ele NÃO é `aria-hidden`: é o que
                          distingue dois perfis de mesmo NOME, e esconder o
                          slug fazia dois cards de mesmo nome announcement
                          idêntico. */}
                      {/* ⚠️ `wrap-anywhere` (e não `break-words`): o `break-word` NÃO
                          reduz a contribuição min-content, e o slug é um
                          identificador em palavra única — o mesmo motivo do
                          e-mail no card da pessoa (MEDIDO no F20). */}
                      <div className="wrap-anywhere text-xs text-muted-foreground">
                        <code>{p.slug}</code>
                      </div>
                      {/* ⚠️ A EMPRESA ENTRA NO NOME ACESSÍVEL (depois do slug):
                          depois do agrupamento, nome E slug se repetem entre
                          empresas, e a lista de links do leitor de tela teria N
                          entradas "Gerente gerente" sem dizer de quem. O
                          cabeçalho do grupo resolve para quem enxerga, não para
                          quem ouve. */}
                      <span className="sr-only">
                        {' '}
                        — {rotuloDaEmpresa(p.tenantId, p.tenantName)}
                      </span>
                      {/* ⚠️ `aria-hidden`: as flags e a contagem são METADADO do
                          perfil, e dentro do link elas entravam no nome acessível
                          ("Editor, editor, Admin: Não, Sistema: Não, 2
                          permissões, link") — o leitor de tela anunciava três
                          fragmentos que não são o destino. O dado continua
                          VISÍVEL; ele só para de ser lido. O mesmo tratamento que
                          a versão recebe em `/users` e o slug recebe em
                          `/users/[id]`. */}
                      <div
                        aria-hidden="true"
                        className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
                      >
                        <span>Admin: {p.isAdmin ? 'Sim' : 'Não'}</span>
                        <span>Sistema: {p.isSystem ? 'Sim' : 'Não'}</span>
                        <span className="tabular-nums">
                          {p.permissionCount} {p.permissionCount === 1 ? 'permissão' : 'permissões'}
                        </span>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </Container>
    );
  }

  // ── Estado 2: as pessoas do perfil ────────────────────────────────────────
  //
  // ⚠️ A LISTA É DA EMPRESA DA SESSÃO (o `X-Tenant-Id` do cookie) — e o
  // perfil efetivo de cada pessoa é o DA MEMBERSHIP dessa empresa, o mesmo
  // campo que a coluna "Perfil atual" de `/admin/users` mostra. SEM EMPRESA na
  // sessão (o admin do SISTEMA), a lista é da base INTEIRA e o perfil
  // efetivo é o GLOBAL — o de uma empresa vive na membership e não é
  // alcançável por ela. É o `escopo` (do dono, `lib/usuarios.ts`) que diz em
  // qual dos dois casos a tela está, e a tela DIZ isso quando é o segundo.
  // ⚠️ A LEITURA DAS PESSOAS TEM O MESMO DONO DE FALHA: uma 401 aqui (o
  // token expirou entre o guard e esta leitura) é sessão expirada, e sem o
  // `catch` ela viraria a página de erro genérica do Next — que manda a pessoa
  // "tentar de novo" em vez de levá-la ao login.
  let pagina: PaginaDeUsuarios;
  try {
    pagina = await listarUsuarios();
  } catch (erro) {
    return telaDaFalhaDeLeitura(erro);
  }
  const { usuarios, truncada, escopo } = pagina;
  const doPerfil = usuariosDoPerfil(usuarios, perfil.id);
  const usuario =
    idDoUsuario === undefined ? undefined : doPerfil.find((u) => u.id === idDoUsuario);
  // ⚠️ A contagem e o vazio são relativos à LISTA — e a lista é a de um escopo
  // (empresa ou sistema) e talvez parcial (as primeiras N). Sem isso a tela
  // afirma um total que ela não mediu.
  const doEscopo = escopo === 'empresa' ? 'da empresa' : 'do sistema';

  return (
    <Container>
      <CabecalhoPagina
        titulo={`Pessoas com o perfil ${perfil.name}`}
        descricao={
          <>
            <code>{perfil.slug}</code> · {rotuloDaEmpresa(perfil.tenantId, perfil.tenantName)} ·{' '}
            {doPerfil.length} {doPerfil.length === 1 ? 'pessoa' : 'pessoas'}
            {/* ⚠️ "nesta LISTA" — a mesma palavra do vazio: a contagem e o
                vazio falam da MESMA lista, e duas palavras para ela fariam a
                pessoa ler "página" num e "lista" no outro. */}
            {truncada ? ' nesta lista' : ''}
          </>
        }
      />
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <LinkTexto href="/admin/profiles">Todos os perfis</LinkTexto>
        {/* ⚠️ O DESTINO É O ID, e não o slug: o slug se repete entre empresas
            e a página de detalhe resolveria o da empresa errada. */}
        <Botao href={`/admin/profiles/${perfil.id}`} variante="secundario">
          Editar perfil
        </Botao>
      </div>

      {escopo === 'sistema' ? (
        // ⚠️ SEM EMPRESA NA SESSÃO, a lista é do SISTEMA inteiro e o perfil que
        // ela resolve de cada pessoa é o perfil GLOBAL — o perfil de uma
        // EMPRESA vive na membership e não é alcançável por esta lista. Sem
        // esta frase, o vazio de um perfil de empresa diria "ninguém tem este
        // perfil" quando a verdade é "esta lista não alcança o vínculo".
        <p className="mt-4 text-sm text-muted-foreground">
          Sem empresa na sessão, esta lista é do sistema inteiro, e o perfil que ela resolve de cada
          pessoa é o perfil global — o perfil de uma empresa só aparece na lista da empresa em que a
          pessoa está.
        </p>
      ) : null}

      {truncada ? (
        // ⚠️ A LISTA ESTÁ TRUNCADA e a tela DIZ. O `nextCursor` da API veio:
        // há mais gente fora desta página, e dizer "12 pessoas" sem isso é
        // afirmar que o perfil tem 12 pessoas — o que é falso.
        <p className="mt-4 text-sm text-muted-foreground">
          Esta lista traz as primeiras {LIMITE_DE_USUARIOS} pessoas {doEscopo}. Quem tem este perfil
          e ficou fora delas não aparece aqui.
        </p>
      ) : null}

      {idDoUsuario !== undefined && usuario === undefined ? (
        // ⚠️ A URL APONTA PARA ALGUÉM QUE NÃO ESTÁ NESTA LISTA — e a tela
        // calava. O link pode ter sido compartilhado depois de a pessoa trocar
        // de perfil, ou o id pode estar além das primeiras N.
        <Alerta variante="erro" className="mt-4">
          A pessoa do link não está com este perfil nesta lista
          {truncada
            ? ` — ela trocou de perfil ou ficou fora das primeiras ${LIMITE_DE_USUARIOS}`
            : ' — ela trocou de perfil'}
          .
        </Alerta>
      ) : null}

      {usuario !== undefined ? (
        // ⚠️ A FICHA VEM ANTES DA LISTA, e o clique numa pessoa muda a QUERY —
        // e o Next.js não rola a tela quando só a query muda. Numa lista de
        // 100, quem clica na 40ª via a ficha renderizada longe acima, fora
        // do viewport. A CORREÇÃO É O `#ficha`: o link da pessoa leva o
        // fragmento, e o Next.js rola até o elemento com esse `id` (o
        // `layout-router.js` do Next 15 faz `scrollIntoView` no
        // `hashFragment` da navegação) — sem Client Component e sem JS
        // próprio, que a app não tem por decisão (as 6 que existem são
        // formulários e o error boundary, docs/web/rotas.md §7). O `tabIndex`
        // é o que permite o `focus()` que o mesmo handler faz: a ficha
        // recebe o foco e o leitor de tela anuncia onde a pessoa está.
        <section id="ficha" tabIndex={-1} className="mt-6">
          <CabecalhoSecao>{usuario.nome}</CabecalhoSecao>
          <dl className="mt-3 text-sm">
            {/* ⚠️ CADA PARÁMETRO/DEFINIÇÃO EM UM `div`: sem o agrupamento, o
                vão entre um rótulo e seu valor é o mesmo de um valor e o
                próximo rótulo — e o par não se distingue do par seguinte. */}
            <div className="mb-4 last:mb-0">
              <dt className="font-medium text-muted-foreground">E-mail</dt>
              <dd className="mt-1 wrap-anywhere text-foreground">{usuario.email}</dd>
            </div>
            <div className="mb-4 last:mb-0">
              <dt className="font-medium text-muted-foreground">Perfil</dt>
              <dd className="mt-1 text-foreground">
                {perfil.name} (<code>{perfil.slug}</code>)
              </dd>
            </div>
            <div className="mb-4 last:mb-0">
              <dt className="font-medium text-muted-foreground">Versão</dt>
              <dd className="mt-1 tabular-nums text-foreground">{usuario.version}</dd>
            </div>
            <div className="mb-4 last:mb-0">
              <dt className="font-medium text-muted-foreground">Criado em</dt>
              <dd className="mt-1 text-foreground">{quandoDe(usuario.createdAt)}</dd>
            </div>
            <div className="mb-0">
              <dt className="font-medium text-muted-foreground">Atualizado em</dt>
              <dd className="mt-1 text-foreground">{quandoDe(usuario.updatedAt)}</dd>
            </div>
          </dl>
        </section>
      ) : null}

      {/* ⚠️ A LISTA DE PESSOAS É UMA SEÇÃO COM NOME — e ela é IRMÃ da ficha,
          não parte dela. Sem o heading, a lista (até 100 itens) ficava dentro
          do `h2` do nome da pessoa selecionada: na árvore de
          acessibilidade, as 100 pessoas pareciam pertencer à ficha de uma
          delas. */}
      <section className="mt-6">
        <CabecalhoSecao>Quem tem este perfil</CabecalhoSecao>
        {doPerfil.length === 0 ? (
          <div className="mt-4">
            {/* ⚠️ O VAZIO É RELATIVO À LISTA — e ele diz qual lista. "Nenhuma
                pessoa com este perfil" é uma negativa ABSOLUTA, e ela é falsa em
                dois casos: quando a lista é parcial (a pessoa pode estar além
                das primeiras N) e quando a lista é do SISTEMA (o perfil de uma
                empresa vive na membership e não aparece aqui). ⚠️ O TÍTULO
                qualifica os DOIS — a negativa absoluta no bucket de SISTEMA
                afirmaria que ninguém tem o perfil quando a pessoa tem, e está
                em outra empresa. */}
            <EstadoVazio
              titulo={
                truncada || escopo === 'sistema'
                  ? 'Nenhuma pessoa com este perfil nesta lista'
                  : 'Nenhuma pessoa com este perfil'
              }
              descricao={
                escopo === 'sistema'
                  ? 'Esta lista resolve o perfil global de cada pessoa. Se o perfil é de uma empresa, as pessoas que o têm só aparecem na lista da empresa em que elas estão.'
                  : 'Atribua este perfil a alguém para que ele apareça aqui.'
              }
              acao={
                // ⚠️ A AÇÃO QUE RESOLVE O VAZIO É ATRIBUIR, e não CRIAR: o
                // vazio aqui é "ninguém tem ESTE perfil", e criar um perfil
                // novo não põe ninguém nele — deixa o vazio como estava.
                // E ela fica SÓ aqui: o cabeçalho não repete o link, para
                // que a tela não tenha dois alvos com o mesmo nome.
                <Botao href="/admin/users" variante="secundario">
                  Atribuir perfis
                </Botao>
              }
            />
          </div>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {doPerfil.map((u) => (
              <li key={u.id} className="min-w-0">
                <Card
                  titulo={u.nome}
                  // ⚠️ O `#ficha` É O QUE ROLA A TELA: sem ele o clique numa
                  // pessoa da 40ª linha deixa a ficha renderizada longe
                  // acima, fora do viewport (o Next.js não rola quando só a
                  // query muda).
                  href={`/admin/profiles?perfil=${perfil.id}&usuario=${u.id}#ficha`}
                  // ⚠️ `aria-current`: a pessoa ABERTA é a que o link da ficha
                  // aponta, e sem o marcador o leitor de tela não diz qual —
                  // a lista tem até 100 itens.
                  atual={u.id === usuario?.id}
                >
                  {/* ⚠️ `wrap-anywhere` e não `break-words`: o e-mail vai a 254
                      caracteres e `break-words` NÃO reduz a contribuição
                      min-content — só `anywhere` reduz (MEDIDO no F20, e-mail de
                      254 chars). */}
                  <div className="wrap-anywhere text-sm text-muted-foreground">{u.email}</div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Container>
  );
}
