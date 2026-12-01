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
// ⚠️ O DRILL-DOWN NÃO É UMA ROTA NOVA: `/admin/profiles/[slug]` já é a tela
// de EDITAR o perfil (permissões e metadados), e o drill-down é a MESMA tela em
// outro estado — o que separa as duas é o PARÂMETRO, não o endereço. Uma rota
// nova seria um segundo lugar para o mesmo perfil, e o admin teria dois
// endereços para a mesma coisa.
//
// ⚠️ A LISTA DE PESSOAS É A PRIMEIRA PÁGINA (100), e a API avisa se há mais
// (`nextCursor`). O atalho é o mesmo de `/admin/users`, e a tela DIZ que a
// lista está truncada — porque um "12 pessoas" sem essas 12 é mentira.

import type * as React from 'react';
import Link from 'next/link';
import { Botao } from '@/components/ui/botao';
import { CabecalhoPagina } from '@/components/ui/cabecalho-pagina';
import { CabecalhoSecao } from '@/components/ui/cabecalho-secao';
import { Container } from '@/components/ui/container';
import { EstadoVazio } from '@/components/ui/estado-vazio';
import { LinkTexto } from '@/components/ui/link-texto';
import { listarPerfis } from '../../../lib/perfil';
import { LIMITE_DE_USUARIOS, listarUsuarios, usuariosDoPerfil } from '../../../lib/usuarios';
import { quandoDe } from '../../../lib/datas';
import { exigirAdmin } from '../guard-admin';

export const dynamic = 'force-dynamic';

/**
 * A query da tela — o estado do drill-down.
 *
 * ⚠️ `perfil` é o SLUG (o que o admin lê e digita) e `usuario` é o UUID (a
 * chave que a API usa). A página resolve o slug contra a lista de perfis — e
 * um slug que não existe volta para a grade de perfis: a URL é um ESTADO, e um
 * estado inválido não é um recurso inexistente.
 */
interface PageProps {
  searchParams: Promise<{ perfil?: string | string[]; usuario?: string | string[] }>;
}

/** O primeiro valor de um parâmetro de query — a repetição é um array. */
function primeiro(valor: string | string[] | undefined): string | undefined {
  if (Array.isArray(valor)) return valor[0];
  return valor;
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
  const slugDoPerfil = primeiro(query.perfil);
  const idDoUsuario = primeiro(query.usuario);

  const profiles = await listarPerfis();
  const perfil =
    slugDoPerfil === undefined ? undefined : profiles.find((p) => p.slug === slugDoPerfil);

  // ── Estado 1: a grade de perfis ────────────────────────────────────────────
  //
  // ⚠️ A GRADE É O ESTADO DE REPOUSA, e o perfil escolhido é o estado de
  // drill-down. Os dois são a MESMA tela (mesmo guard, mesma lista de perfis) —
  // por isso o slug inválido cai aqui, e não numa tela de erro.
  if (perfil === undefined) {
    return (
      <Container>
        <CabecalhoPagina titulo="Perfis de acesso" />
        <div className="mt-4">
          <Botao href="/admin/profiles/new">+ Novo perfil</Botao>
        </div>
        {profiles.length === 0 ? (
          <div className="mt-6">
            <EstadoVazio
              titulo="Nenhum perfil cadastrado"
              descricao="Crie o primeiro perfil para distribuir permissões."
              acao={
                <Botao href="/admin/profiles/new" variante="secundario">
                  Criar perfil
                </Botao>
              }
            />
          </div>
        ) : (
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {profiles.map((p) => (
              <li key={p.id} className="min-w-0">
                <Link
                  href={`/admin/profiles?perfil=${encodeURIComponent(p.slug)}`}
                  className="foco block rounded-md bg-surface p-4 hover:bg-muted"
                >
                  <div className="break-words font-medium text-foreground">{p.name}</div>
                  {/* ⚠️ O SLUG É METADADO (o identificador legível) — e é a
                      tinta secundária. O `aria-hidden` mantém o nome acessível
                      do card igual ao rótulo que ele anuncia: o mesmo
                      tratamento que o slug da empresa recebe em `/users/[id]`. */}
                  <div aria-hidden="true" className="break-words text-sm text-muted-foreground">
                    <code>{p.slug}</code>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Admin: {p.isAdmin ? 'Sim' : 'Não'}</span>
                    <span>Sistema: {p.isSystem ? 'Sim' : 'Não'}</span>
                    <span className="tabular-nums">
                      {p.permissionCount} {p.permissionCount === 1 ? 'permissão' : 'permissões'}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Container>
    );
  }

  // ── Estado 2: as pessoas do perfil ────────────────────────────────────────
  //
  // ⚠️ A LISTA É DA EMPRESA DA SESSÃO (o `X-Tenant-Id` do cookie), e o
  // perfil efetivo de cada pessoa é o DA MEMBERSHIP dessa empresa — é o mesmo
  // campo que a coluna "Perfil atual" de `/admin/users` mostra, e é por ele que
  // as DUAS telas concordam.
  const { usuarios, truncada } = await listarUsuarios();
  const doPerfil = usuariosDoPerfil(usuarios, perfil.id);
  const usuario =
    idDoUsuario === undefined ? undefined : doPerfil.find((u) => u.id === idDoUsuario);

  return (
    <Container>
      <CabecalhoPagina
        titulo={`Pessoas com o perfil ${perfil.name}`}
        descricao={
          <>
            <code>{perfil.slug}</code> · {doPerfil.length}{' '}
            {doPerfil.length === 1 ? 'pessoa' : 'pessoas'}
          </>
        }
      />
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <LinkTexto href="/admin/profiles">Todos os perfis</LinkTexto>
        <Botao href={`/admin/profiles/${perfil.slug}`} variante="secundario">
          Editar perfil
        </Botao>
      </div>

      {truncada ? (
        // ⚠️ A LISTA ESTÁ TRUNCADA e a tela DIZ. O `nextCursor` da API veio:
        // há mais gente fora desta página, e dizer "12 pessoas" sem isso é
        // afirmar que o perfil tem 12 pessoas — o que é falso.
        <p className="mt-4 text-sm text-muted-foreground">
          A lista traz as primeiras {LIMITE_DE_USUARIOS} pessoas da empresa — há mais gente fora
          desta página.
        </p>
      ) : null}

      {usuario !== undefined ? (
        <section className="mt-6">
          <CabecalhoSecao>{usuario.nome}</CabecalhoSecao>
          <dl className="mt-3 space-y-2 text-sm">
            <dt className="font-medium text-muted-foreground">E-mail</dt>
            <dd className="wrap-anywhere text-foreground">{usuario.email}</dd>
            <dt className="font-medium text-muted-foreground">Perfil</dt>
            <dd className="text-foreground">
              {perfil.name} (<code>{perfil.slug}</code>)
            </dd>
            <dt className="font-medium text-muted-foreground">Versão</dt>
            <dd className="tabular-nums text-foreground">{usuario.version}</dd>
            <dt className="font-medium text-muted-foreground">Criado em</dt>
            <dd className="text-foreground">{quandoDe(usuario.createdAt)}</dd>
            <dt className="font-medium text-muted-foreground">Atualizado em</dt>
            <dd className="text-foreground">{quandoDe(usuario.updatedAt)}</dd>
          </dl>
        </section>
      ) : null}

      {doPerfil.length === 0 ? (
        <div className="mt-6">
          <EstadoVazio
            titulo="Nenhuma pessoa com este perfil"
            descricao="Atribua este perfil a alguém para que ele apareça aqui."
            acao={
              <Botao href="/admin/users" variante="secundario">
                Atribuir perfis
              </Botao>
            }
          />
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {doPerfil.map((u) => (
            <li key={u.id} className="min-w-0">
              <Link
                href={`/admin/profiles?perfil=${encodeURIComponent(perfil.slug)}&usuario=${u.id}`}
                className="foco block rounded-md bg-surface p-4 hover:bg-muted"
              >
                <div className="break-words font-medium text-foreground">{u.nome}</div>
                {/* ⚠️ `wrap-anywhere` e não `break-words`: o e-mail vai a 254
                    caracteres e `break-words` NÃO reduz a contribuição
                    min-content — só `anywhere` reduz (MEDIDO no F20, e-mail de
                    254 chars). */}
                <div className="wrap-anywhere text-sm text-muted-foreground">{u.email}</div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}
