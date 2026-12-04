// apps/api/src/modules/mail/domain/ports/outbox-de-email.port.ts
//
// O PORT da outbox de email.
//
// ── O QUE É A OUTBOX ────────────────────────────────────────────────────────
//
// a linha da outbox é o registro "este email tem que sair". Ela é gravada
// NA MESMA TRANSÇÃO da mutação que a produziu (ED8) — é o que faz o email
// não se perder: ou a mutação e a linha existem, ou nenhuma das duas.
//
// ── O CICLO DE VIDA DA LINHA ───────────────────────────────────────────────
//
// `gravar` → (worker) `reclamar` → `marcarEnviado` | `marcarFalho` →
// `apagar` (a poda: a linha morre e o segredo que ela carregava morre com
// ela).
//
// ⚠️ `domain/` é TypeScript puro — nada de `@nestjs/*`, `@prisma/*` nem
// `node:*`.

import type { PendingEmail } from '../../../../shared/domain/pending-email.js';

/** Token de injeção de dependência para `OutboxDeEmailPort`. */
export const OUTBOX_DE_EMAIL_PORT = Symbol('OutboxDeEmailPort');

/**
 * O port da outbox de email.
 *
 * ⚠️ `TTransacao` é o tipo do escopo transacional — e ele é GENÉRICO de
 * propósito: o domínio não sabe o que é um cliente de banco (isso é
 * infraestrutura), mas precisa dizer "grava ESTA linha dentro DAQUELA
 * transação". O adapter declara o tipo concreto; o domínio chama com
 * `unknown`.
 */
export interface OutboxDeEmailPort<TTransacao = unknown> {
  /**
   * Grava o email pendente como linha da outbox.
   *
   * ⚠️ COM `transacao`, a gravação entra NA transação que o chamador abriu
   * — e é isso que fecha ED8: a mutação e a linha da outbox commitam
   * juntas, ou nenhuma das duas. SEM ela, a gravação abre a própria
   * transação e a atomicidade com a mutação se perde.
   *
   * ⚠️ O PARÂMETRO É OBRIGATÓRIO, e não opcional (MEDIDO 2026-12-03, achado
   * da revisão do T4): um parâmetro opcional permite exatamente a quebra
   * que o port existe para fechar — quem chamar sem ele leva a gravação
   * para fora da transação da mutação, e o email se perde no crash.
   */
  gravar(email: PendingEmail, transacao: TTransacao): Promise<void>;

  /**
   * CARREGA a linha pelo id.
   *
   * ⚠️ POR QUE O WORKER PRECISA DISSO: o job da fila carrega SÓ o
   * `outboxId` — é o que mantém o segredo fora do broker (ED7) e o envio
   * idempotente. O conteúdo (destinatário, template, payload) é lido do
   * Postgres no momento do envio.
   *
   * @returns `null` quando a linha não existe (já podada, ou id inválido),
   * quando já foi ENVIADA, ou quando já FALHOU — nos três casos não há o
   * que enviar.
   */
  carregar(outboxId: string): Promise<PendingEmail | null>;

  /**
   * Reclama até `limite` linhas pendentes para envio.
   *
   * ⚠️ É a operação que precisa de `FOR UPDATE SKIP LOCKED`: dois workers
   * disputando a mesma linha não podem sair com ela os dois.
   */
  reclamar(limite: number): Promise<PendingEmail[]>;

  /** Marca a linha como enviada. */
  marcarEnviado(outboxId: string): Promise<void>;

  /**
   * Marca a linha como falhada, guardando o motivo.
   *
   * ⚠️ O motivo é texto de DIAGNÓSTICO — ele vai para a linha, e a linha
   * que falhou não é podada. Ele não pode carregar segredo.
   */
  marcarFalho(outboxId: string, erro: string): Promise<void>;

  /**
   * Apaga a linha — a poda.
   *
   * ⚠️ Só a linha ENVIADA é apagada: a que falhou é o registro do que não
   * saiu. Apagar uma linha que não existe (ou que não foi enviada) é no-op.
   */
  apagar(outboxId: string): Promise<void>;
}
