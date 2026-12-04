// apps/api/src/shared/domain/event-publisher.port.ts
//
// O PORT de publicação de eventos de domínio.
//
// ⚠️ POR QUE O TIPO DE RETORNO É `PendingEmail[]` E NÃO `void`:
//
// o publicador devolve o que os handlers produziram. É isso que permite
// gravar a linha da outbox NA MESMA TRANSÇÃO da mutação (ED8): o use case
// publica, recebe o `PendingEmail[]`, e passa o array para o `save()` — que
// grava a mutação e a linha da outbox juntas. Um publicador que publicasse
// numa FILA devolveria o controle: a mutação confirmaria antes de a linha
// existir, e o email poderia sair antes do commit.
//
// ⚠️ POR QUE ELE É `Promise` E NÃO SÍNCRONO (medido 2026-12-03, decisão de
// produto): o destinatário de um handler **nem sempre está no evento**.
//
// O caso que mediu: o email do evento de PERFIL vai para o `gerente` da
// empresa — e o evento carrega o `tenantId`, não o e-mail. Quem resolve o
// gerente é uma LEITURA (a membership da empresa), e leitura é `await`. Um
// publisher síncrono teria duas saídas ruins: ou o evento carrega o e-mail
// de toda a gerência (e-mail de outra pessoa no evento, que é o que ED7
// existe para evitar), ou o handler não resolve o destinatário.
//
// `Promise` NÃO quebra a ED8: o `await` acontece DENTRO da transação da
// mutação (o use case aguarda o publicador e só depois chama o `save()`), e
// a linha da outbox continua sendo gravada na mesma transação.
//
// O port é declarado aqui, em `shared/domain`, e não em `modules/mail`:
// o `shared` NÃO importa `mail` (o caminho inverso é que vale — `mail` pode
// importar `shared`). É por isso que o `PendingEmail` mora em
// `shared/domain`: o contrato entre o publicador e o BC de email é um
// VALOR compartilhado, não um tipo importado do outro módulo.

import type { DomainEvent } from './domain-event.js';
import type { PendingEmail } from './pending-email.js';

/** Token de injeção de dependência para `EventPublisherPort`. */
export const EVENT_PUBLISHER_PORT = Symbol.for('@projeto/api/shared/EventPublisherPort');

/**
 * Publica eventos de domínio e devolve o que os handlers produziram.
 */
export interface EventPublisherPort {
  /**
   * Entrega cada evento ao handler registrado para o `eventName` dele.
   *
   * ⚠️ Um evento SEM handler registrado devolve `[]` e NÃO lança: nem todo
   * evento de domínio vira email, e um email que ninguém pediu não pode
   * derrubar a mutação de negócio.
   *
   * ⚠️ Um handler que LANÇA propaga a exceção: o email é parte do efeito
   * colateral da mutação (ED8) — se ele falha, a mutação falha, e nenhum
   * commit parcial acontece.
   *
   */
  publicar(eventos: DomainEvent[]): Promise<PendingEmail[]>;
}
