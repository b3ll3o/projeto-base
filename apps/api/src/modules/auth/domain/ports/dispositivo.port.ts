// apps/api/src/modules/auth/domain/ports/dispositivo.port.ts
//
// O PORT dos dispositivos conhecidos.
//
// ⚠️ POR QUE O HASH E NÃO O USER-AGENT: o user-agent é fingerprint de
// navegador — dado pessoal, e dado que muda sozinho (a versão do navegador
// se atualiza, um plugin entra). O que fica no banco é o SHA-256 dele, que
// serve para PERGUNTAR "é o mesmo dispositivo?" — e não como ele é.
//
// ⚠️ E POR QUE ISSO NÃO É PROVA DE NADA: o user-agent é **falsificável**.
// O que o registro mede é "o cliente mudou de user-agent", e não "a pessoa
// está em outro aparelho". Um atacante que copie o user-agent passa
// despercebido — e o aviso que a pessoa receberia seria o do atacante, e
// não o dela. O que o recurso compra é a NOTA de um acesso incomum, e não
// a certeza.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

/** Token de injeção de dependência — sem token o Nest LANÇA. */
export const DISPOSITIVO_PORT = Symbol('DispositivoPort');

export interface DispositivoPort {
  /**
   * REGISTRA o dispositivo e diz se ele é NOVO.
   *
   * ⚠️ "Novo" é "este `(usuário, hash)` não estava registrado" — e o
   * dispositivo já existente tem o `lastSeenAt` atualizado.
   *
   * @returns `'novo'` na primeira vez, `'conhecido'` nas seguintes.
   */
  registrar(userId: string, deviceHash: string): Promise<'novo' | 'conhecido'>;
}
