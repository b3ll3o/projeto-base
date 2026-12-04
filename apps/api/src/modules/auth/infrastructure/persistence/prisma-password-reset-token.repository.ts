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
// Consumir um token invalida os OUTROS tokens da mesma conta.

import { Injectable } from '@nestjs/common';
import {
  clienteDeSistema,
  comEscopoDeSistema,
} from '../../../../shared/infrastructure/prisma/escopo.js';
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
    // ⚠️ (revisão do PR #208) O escopo de sistema ABERTO é o que deixa o
    // lock da conta (abaixo) enxergar a linha de `users`, que tem RLS.
    return comEscopoDeSistema(async (tx) => {
      const alvo = await tx.passwordResetToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true },
      });
      if (alvo === null) return false;

      // ⚠️ (revisão do PR #208) O LOCK DA CONTA serializa os consumos dela:
      // dois tokens da mesma conta consumidos em paralelo travavam as linhas
      // em ordem cruzada, e o Postgres devolvia `40P01` (deadlock) — um 500
      // em vez de "token inválido".
      const bloqueada = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "users" WHERE "id" = ${alvo.userId}::uuid FOR UPDATE
      `;
      // ⚠️ Zero linhas aqui é uma INVARIANTE quebrada (o token tem FK para a
      // conta), e seguir sem o lock seria o mesmo modo de falha silencioso
      // que a migration `20261203000007` documenta: o comando afetaria zero
      // linhas sem dar erro.
      if (bloqueada.length !== 1) {
        throw new Error('a conta do token de recuperação não foi encontrada para o lock');
      }

      const consumidos = await tx.passwordResetToken.updateMany({
        where: { id: alvo.id, usedAt: null, expiresAt: { gt: agora } },
        data: { usedAt: agora },
      });
      if (consumidos.count !== 1) return false;

      // ⚠️ (revisão do PR #208) O RESET INVALIDA OS OUTROS TOKENS DA CONTA:
      // dois pedidos = dois links válidos por 15 min, e um link vazado
      // depois do reset ainda trocava a senha.
      await tx.passwordResetToken.updateMany({
        where: { userId: alvo.userId, usedAt: null },
        data: { usedAt: agora },
      });
      return true;
    });
  }
}

/** O token do port — reexportado para o módulo registrar o adapter. */
export { PASSWORD_RESET_TOKEN_PORT };
