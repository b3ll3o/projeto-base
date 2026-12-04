// apps/api/src/modules/auth/infrastructure/persistence/prisma-limite-de-envio.repository.ts
//
// O ADAPTER do limite de envio por destinatário.
//
// ⚠️ O CONTADOR É A OUTBOX: a pergunta ("quantos emails essa pessoa recebeu
// na última hora?") é respondida pelo índice `(recipient_email,
// created_at)` da `email_outbox` — e não há tabela de contador nova.
//
// ⚠️ A CREDENCIAL É A DE SISTEMA: a linha global da outbox (que é onde o
// email de reset mora) é invisível para a sessão de runtime — e a contagem
// precisa VER a linha global, ou o limite não contaria o proprio reset que
// ele deve limitar.

import { Injectable } from '@nestjs/common';
import { clienteDeSistema } from '../../../../shared/infrastructure/prisma/escopo.js';
import { LIMITE_DE_ENVIO_PORT } from '../../domain/ports/limite-de-envio.port.js';
import type { LimiteDeEnvioPort } from '../../domain/ports/limite-de-envio.port.js';

@Injectable()
export class PrismaLimiteDeEnvioRepository implements LimiteDeEnvioPort {
  async podeEnviar(destinatario: string, limite: number, janela: number): Promise<boolean> {
    const prisma = clienteDeSistema();
    const desde = new Date(Date.now() - janela);
    const enviados = await prisma.emailOutbox.count({
      where: { recipientEmail: destinatario, createdAt: { gte: desde } },
    });
    return enviados < limite;
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { LIMITE_DE_ENVIO_PORT };
