// apps/web/app/admin/users/page.tsx
//
// pt-BR (#93.1 — RBAC, 2026-10-16): lista de users com select para
// atribuir/trocar profile. Server Component + form com Server Action.
//
// pt-BR (2026-12-14): a lista passou de TABELA para o padrão de CARDS do
// sistema (`components/ui/card.tsx`), e a opção "— sem perfil —" deixou de
// existir no escopo da EMPRESA: todo membro tem perfil (o banco resolve o
// `funcionario` quando a membership nasce sem um) e a API responde 400 a
// `profileId: null` com `X-Tenant-Id`. Sem header (bucket global) a opção
// continua: `users.profile_id` NULL é o estado normal de quem tem perfil só
// por empresa.

import type * as React from 'react';
import { revalidatePath } from 'next/cache';
import { Botao } from '@/components/ui/botao';
import { CabecalhoPagina } from '@/components/ui/cabecalho-pagina';
import { Card } from '@/components/ui/card';
import { Container } from '@/components/ui/container';
import { EstadoVazio } from '@/components/ui/estado-vazio';
import { listarPerfis, atribuirPerfil, decidirAtribuicaoPerfil } from '../../../lib/perfil';
import { exigirAdmin, telaDaFalhaDeLeitura } from '../guard-admin';
import { listarUsuarios, LIMITE_DE_USUARIOS } from '../../../lib/usuarios';
import { CLASSE_CONTROLE_COMPACTO } from '@/components/ui/campo';

export const dynamic = 'force-dynamic';

export default async function AdminUsersPage(): Promise<React.JSX.Element> {
  const guarda = await exigirAdmin();
  // `bloqueio: true` e `me` nunca coexistem: o discriminante faz o compilador
  // exigir este return, e foi o que impediu o formulário de vazar para quem não
  // é admin (MEDIDO nos e2e F10/F11/F12 — ver o cabeçalho de guard-admin.tsx).
  if (guarda.bloqueio) return guarda.tela;

  // ⚠️ A LISTA DE PESSOAS TEM UM DONO (`lib/usuarios.ts`), e esta tela e o
  // drill-down de `/admin/profiles` leem a MESMA lista — duas cópias do mesmo
  // pedido divergem com o tempo, e as DUAS telas passariam a discordar sobre
  // quem tem qual perfil.
  let users: Awaited<ReturnType<typeof listarUsuarios>>['usuarios'];
  let truncada: boolean;
  let escopo: Awaited<ReturnType<typeof listarUsuarios>>['escopo'];
  let profiles: Awaited<ReturnType<typeof listarPerfis>>;
  try {
    [{ usuarios: users, truncada, escopo }, profiles] = await Promise.all([
      listarUsuarios(),
      listarPerfis(),
    ]);
  } catch (erro) {
    return telaDaFalhaDeLeitura(erro);
  }

  async function atribuir(formData: FormData): Promise<void> {
    'use server';
    const userId = String(formData.get('userId') ?? '');
    const selecionado = String(formData.get('profileId') ?? '');
    // O perfil atual vem da MESMA fonte que o `defaultValue` do select, então
    // comparar contra ele é o que distingue "não toquei em nada" de "escolhi
    // a opção vazia de propósito".
    const atual = String(formData.get('profileIdAtual') ?? '') || null;

    // pt-BR (#97, M3): a decisão é fail-safe. A opção vazia limpa o perfil com
    // o MESMO PUT e `profileId: null` (não existe DELETE para isso) — mas só
    // quando havia perfil. Sem isso, `Salvar` sem tocar em nada removia o
    // perfil de quem já estava sem perfil. No escopo da empresa a opção vazia
    // não existe (a API responderia 400), então este ramo é só do global.
    if (userId) {
      const decisao = decidirAtribuicaoPerfil({ selecionado, atual });
      if (decisao.tipo === 'atribuir') {
        await atribuirPerfil(userId, decisao.profileId);
      } else if (decisao.tipo === 'remover') {
        await atribuirPerfil(userId, null);
      }
    }
    revalidatePath('/admin/users');
  }

  return (
    <Container>
      <CabecalhoPagina titulo="Atribuir perfis" />

      {truncada ? (
        // ⚠️ A LISTA ESTÁ TRUNCADA, e a tela DIZ. O dono (`lib/usuarios.ts`)
        // traz o sinal (`nextCursor` veio) — e sem o aviso esta tela afirma
        // que viu todo mundo, quando é a PRIMEIRA página (100). É o mesmo
        // recado que o drill-down de `/admin/profiles` dá.
        <p className="mt-4 text-sm text-muted-foreground">
          Esta lista traz as primeiras {LIMITE_DE_USUARIOS} pessoas{' '}
          {escopo === 'empresa' ? 'da empresa' : 'do sistema'}. Quem ficou fora delas não aparece
          aqui.
        </p>
      ) : null}

      {users.length === 0 ? (
        <div className="mt-6">
          <EstadoVazio
            titulo="Nenhuma pessoa nesta lista"
            descricao={
              escopo === 'empresa'
                ? 'Esta empresa ainda não tem membros.'
                : 'Não há contas cadastradas.'
            }
          />
        </div>
      ) : (
        <ul
          aria-label="Pessoas e o perfil atribuído a cada uma"
          className="mt-6 grid gap-3 sm:grid-cols-2"
        >
          {users.map((u) => {
            // pt-BR (#106): o perfil exibido é o EFETIVO no escopo, não o global.
            // `profileId` (users.profile_id) é null para toda conta criada pelo
            // produto, então usá-lo fazia a coluna dizer "sem perfil" para quem
            // tem perfil — em toda linha, sempre.
            //
            // ⚠️ "sem perfil" é o rótulo ÚNICO, para vinculado-sem-perfil e para
            // fora-da-empresa. MEDIDO: a versão que distinguia os dois com
            // "fora desta empresa" quebrou o e2e F12, que semeia o usuário-alvo
            // por `POST /users` — sem membership no tenant — e afirma "sem
            // perfil". Os dois estados pedem a MESMA ação do admin (atribuir um
            // perfil), e a distinção fina fica na API e no tooltip, não numa
            // coluna que a pessoa lê para decidir o que fazer. O que a coluna
            // promete — "esta pessoa não tem perfil AGORA" — continua vero nos
            // dois casos.
            const perfilIdNoEscopo = u.perfilEfetivoNoEscopo;
            // pt-BR (achado 3): o `<select>` só conhece os perfis que
            // `GET /admin/profiles` devolveu. Se `perfilEfetivoNoEscopo` aponta
            // para um perfil GLOBAL (aceito pelo `findProfileId` via
            // `OR: [{ tenantId: null }, { tenantId }]`, mas filtrado por
            // `tenantId` na lista), `atual` é `undefined`.
            //
            // A versão anterior passava o id do membership no hidden
            // `profileIdAtual` e o `''` do dropdown no select: as DUAS fontes
            // discordavam, `decidirAtribuicaoPerfil` via `remover`, e apertar
            // "Salvar" sem editar nada apagava o perfil. A divergência era o
            // gatilho.
            //
            // A correção é o hidden deixar de ser uma fonte independente: ele
            // carrega o que o SELECT está mostrando. Se o perfil não está na
            // lista, o hidden também não o carrega — e salvar sem editar vira
            // no-op, que é o comportamento correto.
            //
            // ⚠️ Isto é fail-safe para o lado que importa: o pior caso é a
            // atribuição não parecer, e não um perfil sumir sem ação nenhuma.
            const atual = profiles.find((p) => p.id === perfilIdNoEscopo);
            const perfilIdExibido = atual?.id ?? '';
            // No escopo da empresa não existe "sem perfil": a opção vazia só
            // aparece para ROTULAR um perfil que a lista não traz (global), e
            // o `value=""` é o que a mantém um no-op.
            const semPerfilNoEscopo =
              escopo === 'sistema' || perfilIdNoEscopo === null || perfilIdNoEscopo === undefined;
            const rotuloDaOpcaoVazia = semPerfilNoEscopo ? '— sem perfil —' : '— perfil global —';
            return (
              <li key={u.id} className="min-w-0">
                <Card titulo={u.nome}>
                  <div className="wrap-anywhere text-xs text-muted-foreground">{u.email}</div>
                  <div className="mt-2 wrap-anywhere text-xs text-muted-foreground">
                    Perfil atual:{' '}
                    {atual ? (
                      <code>{atual.slug}</code>
                    ) : (
                      <em>{semPerfilNoEscopo ? 'sem perfil' : 'perfil global'}</em>
                    )}
                  </div>
                  <form action={atribuir} className="mt-3 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="userId" value={u.id} />
                    <input type="hidden" name="profileIdAtual" value={perfilIdExibido} />
                    {/* pt-BR: sem nome acessível o leitor de tela anuncia um
                        combo box anônimo, 1× por linha. `aria-label` não cria
                        elemento — a estrutura que o e2e mede fica igual. */}
                    <label className="sr-only" htmlFor={`perfil-de-${u.id}`}>
                      Perfil de {u.email}
                    </label>
                    <select
                      id={`perfil-de-${u.id}`}
                      aria-label={`Perfil de ${u.email}`}
                      // `max-w-full`: o select tem a largura intrínseca do maior
                      // option (slug + "(admin)"), e num card de meia coluna ele
                      // transbordaria a 320px.
                      className={`${CLASSE_CONTROLE_COMPACTO} max-w-full`}
                      defaultValue={perfilIdExibido}
                      name="profileId"
                    >
                      {atual === undefined || escopo === 'sistema' ? (
                        <option value="">{rotuloDaOpcaoVazia}</option>
                      ) : null}
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.slug} {p.isAdmin ? '(admin)' : ''}
                        </option>
                      ))}
                    </select>
                    <Botao
                      type="submit"
                      variante="secundario"
                      tamanho="sm"
                      // ⚠️ O nome acessível diz DE QUAL linha (WCAG 2.4.6): o
                      // botão é "Salvar" em N cards da mesma lista, e quem
                      // navega por leitor de tela ouve N "Salvar" idênticos.
                      // O select do MESMO card já se nomeia.
                      aria-label={`Salvar perfil de ${u.email}`}
                    >
                      Salvar
                    </Botao>
                  </form>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </Container>
  );
}
