// apps/web/app/empresa/[id]/page.tsx
//
// pt-BR: a empresa e QUEM está dentro dela. Tela do ADMINISTRADOR DO SISTEMA,
// com o MESMO guard do inventário (`app/admin/tenancy/page.tsx`).
//
// ⚠️ A LEITURA QUE FALHOU tem TRÊS respostas, e o DONO delas é
// `telaDaFalhaDeLeitura` (`app/admin/guard-admin.tsx`): 401 é sessão
// expirada (login), 403 é a API recusando o ator ("Acesso restrito") e o
// resto é serviço fora (retry). O `catch` nu tratava as três como serviço
// fora — e "não existe" NÃO é uma delas: id fora do inventário é
// `notFound()`, que é outra resposta.

import type * as React from 'react';
import { notFound } from 'next/navigation';
import { CabecalhoPagina } from '@/components/ui/cabecalho-pagina';
import { CabecalhoSecao } from '@/components/ui/cabecalho-secao';
import { Botao } from '@/components/ui/botao';
import { Container } from '@/components/ui/container';
import { EstadoVazio } from '@/components/ui/estado-vazio';
import { LinkTexto } from '@/components/ui/link-texto';
import { MembrosDaEmpresa } from '@/components/membros-da-empresa';
import { exigirAdminDoSistema, telaDaFalhaDeLeitura } from '../../admin/guard-admin';
import { listarInventario, vinculo } from '../../../lib/tenancy';
import { exigirSessao } from '../../../lib/sessao';
import type { InventarioAdminTenancyDto } from '@projeto/shared-types';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function DetalheEmpresaPage({
  params,
}: PageProps): Promise<React.JSX.Element> {
  const accessToken = await exigirSessao();

  const guarda = await exigirAdminDoSistema(accessToken);
  // `bloqueio: true` e `me` nunca coexistem: o discriminante faz o compilador
  // exigir este return, e é ele que impede os membros de vazar para quem não
  // é administrador do sistema.
  if (guarda.bloqueio) return guarda.tela;

  const { id } = await params;

  let inventario: InventarioAdminTenancyDto;
  try {
    // shortcut: a tela baixa o INVENTÁRIO INTEIRO (toda pessoa e toda empresa
    // com os seus membros) para desenhar UMA empresa — o endpoint que existe
    // é o inventário, e a leitura por id não existe. Quando a API ganhar
    // `GET /admin/tenancy/empresas/:id`, esta é a linha que muda.
    inventario = await listarInventario(accessToken);
  } catch (erro) {
    // ⚠️ A falha NÃO é tudo "serviço fora": 401 é sessão expirada (login) e
    // 403 é a API recusando o ator (acesso restrito). `telaDaFalhaDeLeitura`
    // é o DONO dessa tabela — a mesma do guard, em `guard-admin.tsx`.
    return telaDaFalhaDeLeitura(erro);
  }

  // pt-BR: id desconhecido é `notFound()` — a empresa não existe, e a tela de
  // "serviço fora" mentiria sobre a causa.
  const empresa = inventario.empresas.find((e) => e.id === id);
  if (empresa === undefined) notFound();

  return (
    <Container>
      <CabecalhoPagina titulo={empresa.nome} descricao={<code>{empresa.slug}</code>} />

      <section className="mt-8">
        <CabecalhoSecao>Membros</CabecalhoSecao>
        {empresa.membros.length === 0 ? (
          // pt-BR: lista vazia é RESPOSTA, não erro — a empresa recém-aberta
          // não tem ninguém dentro. E o estado vazio diz o que a pessoa pode
          // FAZER: o inventário é onde as empresas estão.
          //
          // ⚠️ `mt-6` e não `mt-3`: é o vão que os cards de membros também
          // usam, e um vão diferente entre os dois ramos faria o bloco saltar
          // 12px quando o dado chegasse.
          <div className="mt-6">
            <EstadoVazio
              titulo="Nenhum membro"
              descricao="Esta empresa ainda não tem ninguém dentro dela."
              acao={
                <Botao href="/admin/tenancy" variante="secundario">
                  Ver empresas e usuários
                </Botao>
              }
            />
          </div>
        ) : (
          // ⚠️ O `vinculo` é montado AQUI, e não no componente: o dono do
          // rótulo é `lib/tenancy.ts`, que importa `next/headers` — e um
          // Client Component que o importasse quebraria o build.
          <MembrosDaEmpresa
            // A `key` é a empresa: sem ela, ir de uma empresa para outra
            // preserva a pesquisa e os lotes já revelados.
            key={empresa.id}
            nomeDaEmpresa={empresa.nome}
            membros={empresa.membros.map((membro) => ({
              ...membro,
              vinculo: vinculo(membro.role, membro.perfil),
            }))}
          />
        )}
      </section>

      <div className="mt-8">
        <LinkTexto href="/users">Voltar para usuários</LinkTexto>
      </div>
    </Container>
  );
}
