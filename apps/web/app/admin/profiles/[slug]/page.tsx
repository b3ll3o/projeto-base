// apps/web/app/admin/profiles/[slug]/page.tsx
//
// pt-BR (#93.1 — RBAC, 2026-10-16): detalhe de um perfil — mostra
// metadados (slug, name, isAdmin, isSystem) e a lista de permissões.
// Form simples para togglar permissões (Server Action).
//
// pt-BR (#97): a URL continua sendo `[slug]` — é o que o admin digita — mas o
// slug é RESOLVIDO para o UUID antes de qualquer mutação. Antes, o slug ia
// cru pro path de um `:id` que a API faz por `findById`, e a página dava 404
// sempre. A lista aponta para o ID (ver `perfilDoSegmento`). O catálogo de permissões vem de
// `GET /admin/permissions` (antes era uma lista hardcoded que envelhecia
// junto com a API) e as permissões atuais vêm do próprio `ProfileDetail`.

import type * as React from 'react';
import type { ProfileDetail, ProfileSummary } from '@projeto/shared-types';
import { notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { Botao } from '@/components/ui/botao';
import { CabecalhoSecao } from '@/components/ui/cabecalho-secao';
import { CabecalhoPagina } from '@/components/ui/cabecalho-pagina';
import { Campo } from '@/components/ui/campo';
import { Container } from '@/components/ui/container';
import {
  obterPerfil,
  obterPerfilPorSlug,
  listarPerfis,
  listarPermissoes,
  rotuloDaEmpresa,
  trocarPermissoes,
  atualizarPerfil,
} from '../../../../lib/perfil';
import { ApiError } from '../../../../lib/api-client';
import { exigirAdmin, telaDaFalhaDeLeitura } from '../../guard-admin';
import { CLASSE_CHECKBOX } from '@/components/ui/campo';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ slug: string }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * O perfil do segmento da URL — que é o SLUG (o que o admin digita) ou o ID
 * (o que a lista aponta).
 *
 * O ID entrou porque o slug se REPETE entre empresas: o admin de SISTEMA vê
 * os perfis de todas, e "Gerente" existe em cada uma — pelo slug, o "Editar
 * perfil" do card da ACME abriria o da GLOBEX. O slug continua valendo para
 * o link digitado, e só quando é de UM perfil só na lista.
 *
 * ⚠️ O VO do slug aceita `^[a-z0-9]+(?:-[a-z0-9]+)*$` até 40 caracteres, e um
 * UUID (36) passa: um perfil pode ter slug em forma de UUID. Por isso o 404
 * do ID CAI NO SLUG — sem esse ramo, esse perfil seria inalcançável.
 */
/** O que o segmento da URL resolveu: o perfil, e a dona dele quando a lista a traz. */
type PerfilDoSegmento = { profile: ProfileDetail; dona: ProfileSummary | undefined };

async function perfilDoSegmento(segmento: string): Promise<PerfilDoSegmento | null> {
  if (!UUID.test(segmento)) return obterPerfilPorSlug(segmento);
  try {
    const profile = await obterPerfil(segmento);
    // A dona é RÓTULO, e a lista pode falhar: o perfil e as permissões são o
    // que a tela promete, e uma falha da lista não pode trocar o perfil por
    // "Serviço indisponível".
    const dona = await listarPerfis()
      .then((lista) => lista.find((p) => p.id === segmento))
      .catch(() => undefined);
    return { profile, dona };
  } catch (erro) {
    // Não é ID de ninguém: pode ser um slug em forma de UUID. `null` é o "não
    // existe" que a página transforma em `notFound()` — o mesmo contrato de
    // `obterPerfilPorSlug`.
    //
    // ⚠️ O 403 CAI NO SLUG pelo mesmo caminho: para a sessão de empresa, um ID
    // de perfil de outra empresa respondia 403 e um ID inexistente 404 — a
    // diferença de status é um oráculo de existência. O slug só resolve o que
    // a lista da sessão já mostra, então os dois terminam em `notFound()`.
    if (erro instanceof ApiError && (erro.status === 403 || erro.status === 404)) {
      return obterPerfilPorSlug(segmento);
    }
    throw erro;
  }
}

export default async function AdminProfileDetailPage({
  params,
}: PageProps): Promise<React.JSX.Element> {
  const guarda = await exigirAdmin();
  // `bloqueio: true` e `me` nunca coexistem: o discriminante faz o compilador
  // exigir este return, e foi o que impediu o formulário de vazar para quem não
  // é admin (MEDIDO nos e2e F10/F11/F12 — ver o cabeçalho de guard-admin.tsx).
  if (guarda.bloqueio) return guarda.tela;

  const { slug } = await params;

  let resolvido: PerfilDoSegmento | null;
  let catalogo: Awaited<ReturnType<typeof listarPermissoes>>;
  try {
    [resolvido, catalogo] = await Promise.all([
      // pt-BR: `null` = o slug não existe (a função só devolve isso nesse caso) e
      // vira `notFound()`. Token expirado, 500 e rede caída PROPAGAM — o antigo
      // `.catch(() => null)` transformava os três na mesma tela de "não encontrado",
      // um erro de servidor vestindo a roupa do 404.
      perfilDoSegmento(slug),
      listarPermissoes(),
    ]);
  } catch (erro) {
    return telaDaFalhaDeLeitura(erro);
  }
  if (resolvido === null) {
    notFound();
  }
  // A dona do perfil: o `ProfileDetail` não traz empresa, e depois de um F5 ou
  // de um link colado nada na tela diria de qual empresa é este perfil.
  const { profile, dona } = resolvido;

  const atribuidas = new Set(profile.permissions);

  // pt-BR (#97, M1): o gate é `isSystem`, não `isAdmin`. Medido em
  // `profiles.use-cases.ts` — `atribuir`/`revogar` recusam com
  // `ProfileSystemProtectedException` só quando `isSystem()`; `isAdmin` só é
  // bloqueado no RENAME (`atualizar`), que esta tela não chamava quando este
  // comentário foi escrito (2026-10-19 passou a chamar — gate abaixo). Renderizar o
  // form num perfil de sistema dava duas falhas: erro na API ao marcar, e —
  // pior — com zero mudanças o diff é vazio, nada sai, e o "Salvar" parece ter
  // funcionado. `admin` e `viewer`, os dois do seed, são `isSystem: true`.

  // pt-BR (admin editar perfil, 2026-10-19): `name` e `description` viram
  // formulário. Gate é `isSystem || isAdmin` — `atualizar` recusa os dois
  // (`profiles.use-cases.ts:268,271`) —, ao contrário do gate de PERMISSÕES
  // acima, que é só `isSystem`. Sem a condição, o clique leva 403 garantido.
  async function salvarMetadados(formData: FormData): Promise<void> {
    'use server';
    // shortcut: nenhum `version` viaja com o PATCH, então dois admins na mesma
    // tela sobrescrevem em silêncio — o mesmo limite de `trocarPermissoes`
    // (`lib/perfil.ts:254-259`). O lock otimista do repositório existe
    // (`prisma-profile.repository.ts` compara `version`), mas ele compara contra
    // a versão lida na MESMA requisição, nunca contra a do render — por isso
    // `page.tsx` mostra `versão {n}` na tela sem nada mandar de volta. Quando a
    // API aceitar `If-Match`, o número exibido vira o baseline enviado.
    //
    // shortcut: erro sobe como exceção para o `app/error.tsx` da raiz, igual ao
    // `saveAuthorizations` desta tela e ao `criarPerfil` de `new/page.tsx:50-53`.
    // O 4xx alcançável daqui é só o `ProfileName`: o `minLength={2}` do browser
    // conta comprimento CRU, então `"  a  "` passa e o VO — que mede depois do
    // trim (`profile-name.vo.ts:23-28`) — recusa com 400, e a página inteira
    // some atrás do copy genérico do boundary. Mensagem inline exige
    // `useActionState` + client component; quando o erro esperado aqui for
    // frequente, vale pagar esse custo.
    //
    // `name` NÃO é aparado aqui: o VO já faz isso, e um `.trim()` antes seria
    // redundante. `description` é, porque não tem VO — sem isso o admin "limpa"
    // e grava `" "`, invisível em todo render. E string vazia é "limpar": o que
    // se manda é o que o browser entregou, sem o `...(description !== '' ? …)`
    // de `new/page.tsx:57`.
    const name = String(formData.get('name') ?? '');
    const description = String(formData.get('description') ?? '').trim();
    await atualizarPerfil(profile!.id, { name, description });
    revalidatePath(`/admin/profiles/${slug}`);
    revalidatePath('/admin/profiles');
  }

  async function saveAuthorizations(formData: FormData): Promise<void> {
    'use server';
    const desejadas = formData.getAll('permissionKey').map(String);
    // Falha não é engolida: sem revalidate, o erro sobe e a tela não recarrega
    // fingindo sucesso sobre um estado parcial (ver `trocarPermissoes`).
    // Sem `error.tsx` no app, quem vê isso é a página de erro genérica do Next —
    // a garantia é a de não haver "salvo" falso, não a de exibir a mensagem.
    await trocarPermissoes(profile!.id, profile!.permissions, desejadas);
    revalidatePath(`/admin/profiles/${slug}`);
    revalidatePath('/admin/profiles');
  }

  return (
    <Container>
      <CabecalhoPagina
        titulo={`Perfil: ${profile.name}`}
        descricao={
          <>
            <code>{profile.slug}</code> · versão{' '}
            <span className="tabular-nums">{profile.version}</span>
            {dona === undefined ? null : ` · ${rotuloDaEmpresa(dona.tenantId, dona.tenantName)}`}
          </>
        }
      />

      <section className="mt-8">
        <CabecalhoSecao>Flags</CabecalhoSecao>
        <ul className="mt-3 space-y-1 text-sm text-foreground">
          <li>isAdmin: {profile.isAdmin ? 'Sim' : 'Não'} (bypass total no guard)</li>
          <li>isSystem: {profile.isSystem ? 'Sim' : 'Não'} (protegido contra DELETE)</li>
        </ul>
      </section>

      <section className="mt-8">
        <CabecalhoSecao>Metadados</CabecalhoSecao>
        {profile.isSystem || profile.isAdmin ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Perfil de {profile.isSystem ? 'sistema' : 'administrador'}: nome e descrição são{' '}
            <strong>somente leitura</strong>. A API recusa alterações.
          </p>
        ) : (
          <form action={salvarMetadados} className="mt-3 space-y-4 text-sm">
            <Campo
              id="name"
              rotulo="Nome"
              type="text"
              name="name"
              defaultValue={profile.name}
              required
              minLength={2}
              maxLength={80}
            />
            <Campo
              id="description"
              rotulo="Descrição"
              type="text"
              name="description"
              defaultValue={profile.description ?? ''}
            />
            <Botao type="submit">Salvar metadados</Botao>
          </form>
        )}
      </section>

      <section className="mt-8">
        <CabecalhoSecao>
          Permissões <span className="tabular-nums">({profile.permissions.length})</span>
        </CabecalhoSecao>
        {profile.isSystem ? (
          <>
            <p className="mt-3 text-sm text-muted-foreground">
              Perfil de sistema: as permissões são <strong>somente leitura</strong>. A API recusa
              alterações com <code>ProfileSystemProtectedException</code>.
            </p>
            <ul className="mt-3 space-y-1 text-sm text-foreground">
              {catalogo.map((k) => (
                <li key={k}>
                  <code>{k}</code> {atribuidas.has(k) ? 'Sim' : 'Não'}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <form action={saveAuthorizations} className="mt-3">
            <ul className="space-y-1">
              {catalogo.map((k) => (
                <li key={k}>
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      name="permissionKey"
                      value={k}
                      defaultChecked={atribuidas.has(k)}
                      className={CLASSE_CHECKBOX}
                    />
                    <code>{k}</code>
                  </label>
                </li>
              ))}
            </ul>
            <Botao type="submit" className="mt-4">
              Salvar
            </Botao>
          </form>
        )}
      </section>
    </Container>
  );
}
