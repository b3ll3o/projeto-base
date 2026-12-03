// apps/api/src/modules/mail/domain/ports/destinatario.port.ts
//
// O PORT de resolução do destinatário.
//
// ── POR QUE O HANDLER NÃO LÊ O E-MAIL DO EVENTO ────────────────────────────
//
// o evento de "usuário criado" carrega o `aggregateId` (o id da pessoa) — e
// só. O e-mail e o nome NÃO são dados do evento: eles são o ESTADO da
// pessoa, e o estado muda (o e-mail pode ser atualizado depois de criado).
//
// ⚠️ E, no momento da criação, o registro pode ainda NÃO estar visível para
// a porta: a mutação que cria a pessoa é a mesma transação que grava a
// linha da outbox (ED8), e a leitura da pessoa de dentro dela não enxerga
// a escrita que ela própria fez. Por isso o handler resolve o destinatário
// por este port — e por isso este port existe.
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

import type { DestinatarioDeEmail } from '../../../../shared/domain/pending-email.js';

/** Token de injeção de dependência para `DestinatarioPort`. */
export const DESTINATARIO_PORT = Symbol('DestinatarioPort');

/**
 * O port de resolução do destinatário.
 */
export interface DestinatarioPort<TTransacao = unknown> {
  /**
   * A pessoa pelo id — o e-mail e o nome que o email vai endereçar.
   *
   * ⚠️ `null` quando a pessoa não existe (ou não está visível): o handler
   * decide o que fazer — e "não há destinatário" não é a mesma coisa que
   * "falhou o envio".
   *
   * ⚠️ A TRANSAÇÃO É OBRIGATÓRIA, e não opcional (MEDIDO 2026-12-03, achado
   * da revisão do T4): o handler roda DENTRO da transação da mutação, e a
   * leitura do destinatário tem que sair da MESMA transação — é ela que
   * enxerga o escopo de empresa (a RLS) e a escrita que ela própria fez.
   * Com a transação opcional, o adapter teria de abrir a SUA — e a leitura
   * sairia de fora da transação que a invocou, que é o defeito que o
   * parâmetro existe para fechar.
   */
  porUserId(userId: string, transacao: TTransacao): Promise<DestinatarioDeEmail | null>;
}
