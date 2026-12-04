// apps/api/src/modules/auth/infrastructure/persistence/prisma-limite-de-envio.repository.ts
//
// O ADAPTER do limite de envio por destinatário.
//
// ⚠️ O REGISTRO É A TABELA `envios_por_destinatario`, e não a outbox: a linha
// da outbox é APAGADA depois do envio (é o que mata o segredo que ela
// carrega), então contar a outbox contava ZERO assim que o worker worked — e
// o limite não limitava.
//
// ⚠️ E É ATÔMICO: o `pg_advisory_xact_lock` serializa os pedidos da MESMA
// chave, e a contagem e o insert acontecem na mesma transação. Sem o lock,
// N pedidos paralelos leem 0 e passam juntos — e o ataque "varia o IP" é
// paralelo.
//
// ⚠️ A CREDENCIAL É A DE SISTEMA, com o escopo de sistema ABERTO: o limite é
// global (o reset acontece antes de existir empresa), e o runtime não
// alcança esta tabela.

import { Injectable } from '@nestjs/common';
import { comEscopoDeSistema } from '../../../../shared/infrastructure/prisma/escopo.js';
import { LIMITE_DE_ENVIO_PORT } from '../../domain/ports/limite-de-envio.port.js';
import type { LimiteDeEnvioPort } from '../../domain/ports/limite-de-envio.port.js';

@Injectable()
export class PrismaLimiteDeEnvioRepository implements LimiteDeEnvioPort {
  async registrarEnvio(chave: string, limite: number, janela: number): Promise<boolean> {
    const desde = new Date(Date.now() - janela);
    return comEscopoDeSistema(async (tx) => {
      // A chave é o argumento do lock: dois fluxos ou dois destinatários não
      // se serializam (a menos que o `hashtext` colida, que é inofensivo).
      //
      // ⚠️ (revisão do PR #208) O lock é o `try`, e não o que espera: N
      // pedidos paralelos para a mesma chave enfileirados atrás de um lock
      // que espera segurariam N conexões do pool até o timeout da transação,
      // e as rotas alheias tomariam 500. Quem não pega o lock é tratado como
      // "limite atingido" — que é o que um burst é.
      const tentativa = await tx.$queryRaw<{ livre: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext(${chave})) AS livre
      `;
      if (tentativa[0]?.livre !== true) return false;

      // A poda é por JANELA, e não por chave: a linha de uma chave que nunca
      // volta (um e-mail que ninguém pediu de novo) sairia para sempre, e a
      // tabela cresceria sem limite. Ela é do próprio adapter, não de um job.
      await tx.envioPorDestinatario.deleteMany({ where: { criadoEm: { lt: desde } } });

      const naJanela = await tx.envioPorDestinatario.count({
        where: { chave, criadoEm: { gte: desde } },
      });
      if (naJanela >= limite) return false;

      await tx.envioPorDestinatario.create({ data: { chave } });
      return true;
    });
  }

  async estornarEnvio(chave: string): Promise<void> {
    await comEscopoDeSistema(async (tx) => {
      const alvo = await tx.envioPorDestinatario.findFirst({
        where: { chave },
        orderBy: { criadoEm: 'desc' },
        select: { id: true },
      });
      if (alvo !== null) await tx.envioPorDestinatario.delete({ where: { id: alvo.id } });
    });
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { LIMITE_DE_ENVIO_PORT };
