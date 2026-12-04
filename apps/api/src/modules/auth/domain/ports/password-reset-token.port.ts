// apps/api/src/modules/auth/domain/ports/password-reset-token.port.ts
//
// O PORT dos tokens de recuperação de senha.
//
// ⚠️ O TOKEN CRU NÃO FICA AQUI — nem no banco. O que se guarda é o
// SHA-256 dele: o token tem 256 bits de entropia (gerado pelo servidor), e
// por isso o hash dispensa argon2 (argon2 é para senha, que a pessoa escolhe
// — e por isso é de baixa entropia) e dispensa "pepper" (que quebraria o
// backfill, porque o pepper morre com o processo).
//
// ⚠️ O CONSUMO É ÚNICO E ATÔMICO: `consumir` marca o token usado e diz se
// foi ELE — dois resets simultâneos com o mesmo token: um ganha, o outro
// pega `false` (e o chamador responde a mesma coisa para os dois).
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

/** Token de injeção de dependência — sem token o Nest LANÇA. */
export const PASSWORD_RESET_TOKEN_PORT = Symbol('PasswordResetTokenPort');

/** O token pendente, como o port o devolve. */
export interface TokenDeResetPendente {
  /** O id da pessoa — a conta que o token pode destravar. */
  readonly userId: string;
  /** A validade. */
  readonly expiraEm: Date;
  /** Quando foi usado — `null` enquanto o token vale. */
  readonly usadoEm: Date | null;
}

export interface PasswordResetTokenPort {
  /**
   * REGISTRA o token pedido.
   *
   * @param userId a conta que pediu.
   * @param tokenHash o SHA-256 do token cru.
   * @param expiraEm a validade (15 minutos).
   */
  criar(userId: string, tokenHash: string, expiraEm: Date): Promise<void>;

  /**
   * LÊ o token pelo HASH — ou `null` se não existe.
   *
   * ⚠️ Devolve o token **usado ou não**: a decisão de "este token já
   * serviu" é do chamador (a mensagem é a mesma para todo token recusado).
   */
  buscarPorHash(tokenHash: string): Promise<TokenDeResetPendente | null>;

  /**
   * CONSOME o token — se ele ainda valer.
   *
   * @returns `true` quando ESTE consumo marcou o token (o chamador pode
   * trocar a senha), e `false` quando o token não existia, já tinha sido
   * usado, ou estava expirado.
   */
  consumir(tokenHash: string, agora: Date): Promise<boolean>;
}
