// apps/api/src/modules/mail/infrastructure/persistence/prisma-destinatario.repository.ts
//
// O ADAPTER do port de destinatário — a leitura dos gerentes de uma empresa.
//
// ── POR QUE A LEITURA ABRE A PRÓPRIA TRANSAÇÃO ──────────────────────────────
//
// o destinatário do email de PERFIL é o `gerente` da empresa — e a empresa é
// um ESCOPO, não um filtro do código: é a RLS que decide o alcance da
// leitura. O adapter abre a transação com `comEscopo(prisma, tenantId, …)`,
// e é ela que carrega o escopo.
//
// ⚠️ POR QUE NÃO A TRANSAÇÃO DA MUTAÇÃO: no instante em que o handler roda,
// a transação da mutação AINDA NÃO EXISTE — o use case publica o evento
// ANTES de chamar o `save()`, e é o `save()` que abre a transação. Passar
// uma transação pelo port seria passar uma que não existe.
//
// ⚠️ E POR QUE ISSO NÃO QUEBRA A ED8: a ED8 é sobre a ESCRITA — a linha da
// outbox tem que ser gravada NA MESMA transação da mutação (e é o que o
// `save()` faz). A LEITURA do destinatário é uma consulta separada, e ela é
// consistente com o que a mutação está gravando: as duas falam do mesmo
// escopo (a empresa do perfil).

import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service.js';
import { comEscopo } from '../../../../shared/infrastructure/prisma/escopo.js';
import { DESTINATARIO_PORT } from '../../domain/ports/destinatario.port.js';
import type { DestinatarioPort } from '../../domain/ports/destinatario.port.js';
import type { DestinatarioDeEmail } from '../../../../shared/domain/pending-email.js';

/**
 * O PAPEL do dono da empresa.
 *
 * ⚠️ O NOME É LITERAL DEPOIS DE UMA RENAME (2026-10-22): o papel era
 * `dono`, e virou `gerente` — "dono" não descrevia o cargo. A fonte da
 * verdade é `modules/tenancy/domain/perfis-da-empresa.ts`.
 */
const PAPEL_DE_GERENTE = 'gerente';

@Injectable()
export class PrismaDestinatarioRepository implements DestinatarioPort {
  // ⚠️ O `@Inject` EXPLÍCITO não é redundante: `tsx`/`esbuild` (o que roda
  // os testes) não emitem a metadata de DI, e sem o token o container
  // resolveria o parâmetro como `undefined` — o mesmo modo de falha que o
  // `JwtAuthGuard` do repo já documenta.
  constructor(@Inject(PrismaService) private readonly prisma: PrismaClient) {}

  /**
   * Os gerentes da empresa — as pessoas que recebem o email de perfil.
   */
  async gerentesDaEmpresa(tenantId: string): Promise<DestinatarioDeEmail[]> {
    return comEscopo(this.prisma, tenantId, async (tx) => {
      const memberships = await tx.tenantMembership.findMany({
        where: { tenantId, role: PAPEL_DE_GERENTE },
        select: { user: { select: { email: true, name: true } } },
      });

      return memberships.map((m) => ({ email: m.user.email, nome: m.user.name }));
    });
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { DESTINATARIO_PORT };
