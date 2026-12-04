// apps/api/src/modules/mail/infrastructure/persistence/prisma-pendencia-de-email.repository.ts
//
// O ADAPTER do port de pendências de email — o caminho do LOGIN.
//
// ⚠️ POR QUE ELE ABRE A PRÓPRIA TRANSAÇÃO: o login não tem mutação para
// ser atômica com (nada muda na conta), e a camada de application não abre
// transação (ela não conhece a `infrastructure`). O email de login é
// **global** — e a linha global é invisível para a sessão de runtime — então
// a transação é da **credencial de sistema**.
//
// ⚠️ E POR QUE ISSO NÃO É A ED8 QUEBRADA: a ED8 é sobre a MUTAÇÃO e o
// registro do efeito colateral na MESMA transação. O login não muta nada —
// logo, não há o que ser atômico com, e a única garantia que importa é a
// de não perder o email (e a linha está no Postgres assim que a transação
// fecha).

import { Injectable } from '@nestjs/common';
import { comEscopoDeSistema } from '../../../../shared/infrastructure/prisma/escopo.js';
import { gravaEmailsNaOutbox } from '../../../../shared/infrastructure/prisma/grava-emails-na-outbox.js';
import { PENDENCIA_DE_EMAIL_PORT } from '../../../../shared/domain/pendencia-de-email.port.js';
import type { PendenciaDeEmailPort } from '../../../../shared/domain/pendencia-de-email.port.js';
import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

@Injectable()
export class PrismaPendenciaDeEmailRepository implements PendenciaDeEmailPort {
  async gravar(pendentes: readonly PendingEmail[]): Promise<void> {
    if (pendentes.length === 0) return;

    await comEscopoDeSistema(async (tx) => {
      await gravaEmailsNaOutbox(tx, pendentes);
    });
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { PENDENCIA_DE_EMAIL_PORT };
