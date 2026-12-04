// apps/api/src/modules/auth/domain/travamento-de-conta.ts
//
// O SERVIÇO DE DOMÍNIO que_constrói o evento de conta travada.
//
// ⚠️ POR QUE ELE VIVE NO DOMÍNIO: a regra ED3 diz que só o DOMÍNIO
// constrói evento — a camada de application recebe. E o "quem trava a conta"
// é uma regra de negócio (o limite por conta, a janela), não uma io.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

import { ContaBloqueadaEvent } from './events/conta-bloqueada.event.js';

/**
 * O EVENTO de conta travada.
 *
 * ⚠️ É uma FUNÇÃO e não um método: ela não tem estado, e o estado (o
 * contador de tentativas) mora no port.
 */
export function eventoDeContaBloqueada(
  aggregateId: string,
  version: number,
  email: string,
  nome: string,
  quando: Date,
): ContaBloqueadaEvent {
  return new ContaBloqueadaEvent(aggregateId, version, email, nome, quando);
}
