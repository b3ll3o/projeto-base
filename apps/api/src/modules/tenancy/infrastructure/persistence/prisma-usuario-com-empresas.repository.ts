// apps/api/src/modules/tenancy/infrastructure/persistence/prisma-usuario-com-empresas.repository.ts
//
// pt-BR (2026-12-03): implementação Prisma do detalhe de UMA pessoa — a pessoa
// e as empresas dela NO ESCOPO QUE O ATOR PODE VER.
//
// ⚠️ O ESCOPO FILTRA EM DUAS LINHAS, e as DUAS são necessárias:
//
//   - a CREDENCIAL (`comEscopoDeEmpresa`): `escopoDoTenant === null` abre o
//     bucket de SISTEMA (a credencial de sistema, #118) e um uuid abre o
//     escopo DA EMPRESA — onde a RLS (`memberships_leitura`,
//     `no_escopo_atual(tenant_id, false)`) devolve SÓ as memberships daquela
//     empresa;
//   - o `where` (a linha de baixo): o MESMO escopo, escrito na query. A RLS
//     sozinha NÃO basta — a conexão do DONO (superuser) a ignora por
//     completo, e é assim que a e2e sobe a aplicação (o mesmo furo que o
//     #118 mediu no login).
//
// E a pessoa que não é membro do escopo devolve `null` (404) — pela policy
// `users_leitura` (`usuario_no_escopo(id)`) e pelo `where`.
//
// ⚠️ A MESMA CONSULTA serve os dois escopos, e é por isso que a porta é nova:
// `listarEmpresasDoUsuario` roda em `comEscopoDeSistema` SEMPRE, e devolveria
// as empresas de uma pessoa alheia em todas as empresas — o vazamento
// cross-tenant que esta tela precisa evitar.
//
// ⚠️ O `deletedAt: null` é o MESMO filtro do inventário
// (`prisma-admin-tenancy.repository.ts:146`): a conta apagada não é pessoa
// para ninguém, e a tela do web trata a pessoa apagada pelo HISTÓRICO (o
// `snapshot` da última versão), não por esta leitura.

import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';

import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service.js';
import { comEscopoDeEmpresa } from '../../../../shared/infrastructure/prisma/escopo.js';
import { slugEfetivo } from '../../domain/perfil-efetivo.js';
import type { UsuarioComEmpresas } from '../../domain/ports/admin-tenancy-repository.port.js';
import type { UsuarioComEmpresasRepositoryPort } from '../../domain/ports/usuario-com-empresas.port.js';

@Injectable()
export class PrismaUsuarioComEmpresasRepository implements UsuarioComEmpresasRepositoryPort {
  /** pt-BR: o mesmo motivo de `PrismaTenantMembershipRepository` — o parâmetro
   *  é tipado como `PrismaClient`, apagado em runtime; sem o token o Nest
   *  LANÇA no boot. E é o client do RUNTIME: o bucket de SISTEMA é aberto
   *  pela credencial de sistema, dentro de `comEscopoDeEmpresa`. */
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  async detalhar(
    userId: string,
    escopoDoTenant: string | null,
  ): Promise<UsuarioComEmpresas | null> {
    return comEscopoDeEmpresa(this.prisma, escopoDoTenant, async (tx) => {
      const usuario = await tx.user.findFirst({
        where: {
          id: userId,
          deletedAt: null,
          // ⚠️ O ESCOPO TAMBÉM NO `where` — e não só na RLS. A policy
          // `users_leitura` (`usuario_no_escopo(id)`) é a segunda linha, e ela
          // só vale quando a conexão é o PAPEL DE RUNTIME: o dono (superuser)
          // ignora a RLS por completo — e é assim que a e2e e a integração
          // sobem a aplicação (o mesmo furo que o #118 mediu no login).
          //
          // O filtro que ninguém pode esquecer porque está no `where` é a
          // forma como o repositório garante a DONA do escopo: sem ele, a
          // pessoa de outra empresa apareceria (com o nome e o e-mail dela)
          // em qualquer ambiente cuja conexão não seja o papel de runtime.
          ...(escopoDoTenant === null
            ? {}
            : { memberships: { some: { tenantId: escopoDoTenant } } }),
        },
        select: {
          id: true,
          name: true,
          email: true,
          memberships: {
            // ⚠️ E O FILTRO DAS EMPRESAS É O MESMO ESCOPO — pelo mesmo motivo:
            // a lista de empresas da pessoa é a do escopo de quem pergunta.
            ...(escopoDoTenant === null ? {} : { where: { tenantId: escopoDoTenant } }),
            // ⚠️ A ORDEM DAS EMPRESAS É FUNCIONAL, e é a mesma do inventário
            // (`prisma-admin-tenancy.repository.ts:154`): por nome de empresa,
            // e o `id` desempata — `tenants.name` NÃO é único, e sem ele a
            // ordem muda depois de qualquer UPDATE.
            orderBy: [{ tenant: { name: 'asc' } }, { id: 'asc' }],
            select: {
              role: true,
              profileId: true,
              tenant: { select: { id: true, name: true, slug: true } },
            },
          },
        },
      });

      // `null` = a pessoa não existe NO ESCOPO PEDIDO (não existe, foi apagada,
      // ou não é membro da empresa do escopo). É resposta, não defeito.
      if (usuario === null) return null;

      // ⚠️ O perfil vem numa SEGUNDA query, e não no `select` da membership:
      // com a relação OBRIGATÓRIA (`profile_id` NOT NULL), o Prisma LANÇA
      // "Field profile is required to return data, got 'null' instead" quando a
      // RLS esconde o perfil de outra empresa — e o contrato é `perfil: null`,
      // não 500. Um `findMany` devolve só o que a policy deixa ver.
      const perfis = await tx.profile.findMany({
        where: { id: { in: usuario.memberships.map((membership) => membership.profileId) } },
        select: { id: true, slug: true, tenantId: true },
      });
      const perfilPorId = new Map(perfis.map((perfil) => [perfil.id, perfil]));

      return {
        id: usuario.id,
        nome: usuario.name,
        email: usuario.email,
        empresas: usuario.memberships.map((membership) => ({
          id: membership.tenant.id,
          nome: membership.tenant.name,
          slug: membership.tenant.slug,
          role: membership.role,
          // ⚠️ O PERFIL EFETIVO — e o dono do critério é
          // `domain/perfil-efetivo.ts`: um `profile_id` apontando para o perfil
          // de OUTRA empresa não resolve perfil nenhum, e a tela mostraria um
          // perfil que a API não resolve para aquela empresa.
          perfil: slugEfetivo(perfilPorId.get(membership.profileId) ?? null, membership.tenant.id),
        })),
      };
    });
  }
}
