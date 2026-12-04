// apps/api/src/shared/domain/pendencia-de-email.port.ts
//
// O PORT de gravar os emails pendentes na outbox.
//
// ⚠️ POR QUE ELE MORA NO `shared` (e não no BC de mail): quem depende dele
// é o BC de **auth**, e o BC de mail já depende do **auth** (os handlers
// importam as classes dos eventos). Se o port morasse no mail, os dois BCs
// se importariam — e o ciclo de import ES é um bug esperando.
//
// No `shared`, a dependência fica: `auth → shared` e `mail → shared` — e o
// `mail → auth` (dos eventos) continua sendo de mão única.
//
// ⚠️ POR QUE EXISTE UM PORT ALÉM DO `OUTBOX_DE_EMAIL_PORT` (do BC de mail):
// o `OUTBOX_DE_EMAIL_PORT` exige a TRANSAÇÃO do chamador — e é o que fecha a
// ED8 no caminho da MUTAÇÃO (a linha da outbox commita com a conta). O
// login não tem mutação para ser atômica com, e o `auth` não deve abrir
// transação por conta própria (a camada de application não conhece
// `infrastructure`). Este port é o caminho do login: ele abre a própria
// transação, na credencial de SISTEMA (o email de autenticação é global).

import type { PendingEmail } from './pending-email.js';

/** Token de injeção de dependência — sem token o Nest LANÇA. */
export const PENDENCIA_DE_EMAIL_PORT = Symbol('PendenciaDeEmailPort');

export interface PendenciaDeEmailPort {
  /**
   * Grava os emails pendentes na outbox — em uma transação própria.
   *
   * @param pendentes os emails a enfileirar. A lista vazia não abre nem
   * fecha nada.
   */
  gravar(pendentes: readonly PendingEmail[]): Promise<void>;
}
