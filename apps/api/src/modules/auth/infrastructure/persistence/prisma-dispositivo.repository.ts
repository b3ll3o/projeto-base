// apps/api/src/modules/auth/infrastructure/persistence/prisma-dispositivo.repository.ts
//
// O ADAPTER do port de dispositivos — a BASE do "login em dispositivo novo".
//
// ⚠️ A CREDENCIAL É A DE SISTEMA: a tabela `user_devices` não tem RLS (o
// dispositivo é da CONTA, e a conta é global — D4), e o `REVOKE` do runtime
// é o que exclui. É o mesmo desenho de `login_tentativas`.
//
// ⚠️ O QUE É GRAVADO É O HASH: o user-agent em claro é fingerprint de
// navegador (dado pessoal, e dado que muda sozinho). O SHA-256 basta para
// a pergunta que o registro faz — "é o mesmo dispositivo?".

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { clienteDeSistema } from '../../../../shared/infrastructure/prisma/escopo.js';
import { DISPOSITIVO_PORT } from '../../domain/ports/dispositivo.port.js';
import type { DispositivoPort } from '../../domain/ports/dispositivo.port.js';

@Injectable()
export class PrismaDispositivoRepository implements DispositivoPort {
  /**
   * Registra o dispositivo e diz se ele é novo.
   *
   * ⚠️ A CORRIDA (dois logins simultâneos do mesmo dispositivo novo): o
   * `create` pode bater no `@unique` de `(user_id, device_hash)` — e o
   * perdedor da corrida **não** é um dispositivo novo (o outro login já o
   * registrou). Por isso o `P2002` é tratado como `'conhecido'`.
   */
  async registrar(userId: string, deviceHash: string): Promise<'novo' | 'conhecido'> {
    const prisma = clienteDeSistema();

    const existente = await prisma.userDevice.findUnique({
      where: { userId_deviceHash: { userId, deviceHash } },
    });

    if (existente !== null) {
      await prisma.userDevice.update({
        where: { id: existente.id },
        data: { lastSeenAt: new Date() },
      });
      return 'conhecido';
    }

    try {
      await prisma.userDevice.create({
        data: { userId, deviceHash, lastSeenAt: new Date() },
      });
      return 'novo';
    } catch (erro) {
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002') {
        // A corrida acima: outro login registrou o mesmo dispositivo.
        return 'conhecido';
      }
      throw erro;
    }
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { DISPOSITIVO_PORT };
