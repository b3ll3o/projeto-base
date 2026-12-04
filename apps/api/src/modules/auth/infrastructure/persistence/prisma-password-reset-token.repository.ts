// apps/api/src/modules/auth/infrastructure/persistence/prisma-password-reset-token.repository.ts
//
// O ADAPTER do port de tokens de recuperação de senha.
//
// ⚠️ A CREDENCIAL É A DE SISTEMA: a tabela `password_reset_tokens` não tem
// RLS (o escopo do token é a CONTA — e não há empresa no meio), e o
// `REVOKE` do runtime é o que exclui. É o mesmo desenho de `login_tentativas`.
//
// ⚠️ O CONSUMO É ATÔMICO: o `updateMany` com `used_at IS NULL` só bate em
// token não usado, e o `count` diz se foi ESTE consumo. Dois resets
// simultâneos: um pega 1, o outro pega 0 — e o perdedor não troca a senha.

import { Injectable } from '@nestjs/common';
import { clienteDeSistema } from '../../../../shared/infrastructure/prisma/escopo.js';
import {
  PASSWORD_RESET_TOKEN_PORT,
  type PasswordResetTokenPort,
  type TokenDeResetPendente,
} from '../../domain/ports/password-reset-token.port.js';

@Injectable()
export class PrismaPasswordResetTokenRepository implements PasswordResetTokenPort {
  async criar(userId: string, tokenHash: string, expiraEm: Date): Promise<void> {
    const prisma = clienteDeSistema();
    await prisma.passwordResetToken.create({ data: { userId, tokenHash, expiresAt: expiraEm } });
  }

  async buscarPorHash(tokenHash: string): Promise<TokenDeResetPendente | null> {
    const prisma = clienteDeSistema();
    const linha = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (linha === null) return null;
    return {
      userId: linha.userId,
      expiraEm: linha.expiresAt,
      usadoEm: linha.usedAt,
    };
  }

  async consumir(tokenHash: string, agora: Date): Promise<boolean> {
    const prisma = clienteDeSistema();
    const consumidos = await prisma.passwordResetToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: agora } },
      data: { usedAt: agora },
    });
    return consumidos.count === 1;
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { PASSWORD_RESET_TOKEN_PORT };
