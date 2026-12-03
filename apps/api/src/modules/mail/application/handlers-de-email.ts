// apps/api/src/modules/mail/application/handlers-de-email.ts
//
// O REGISTRO dos handlers de email — preenchido em RUNTIME.
//
// ⚠️ POR QUE O REGISTRO É PREENHIDO EM RUNTIME E NÃO POR IMPORT ESTÁTICO:
//
// o `shared` (onde vive o `EventRegistry`) NÃO pode importar o BC de mail:
// a dependência aponta para dentro (`mail` → `shared`), e nunca o
// contrário. Se o registro fosse uma lista escrita no fonte, o `shared`
// passaria a conhecer os handlers do `mail`.
//
// Por isso o `mail` é quem REGISTRA, e o registro acontece no
// `onModuleInit` — depois que o container subiu.
//
// ⚠️ A LISTA ESTÁ VAZIA DE PROPÓSITO:
//
// os handlers (um por evento) são a T5 do plano. Este arquivo é o LUGAR
// onde eles entram — e a lista vazia é o que o gate `check-event-driven`
// (ED5) vai encontrar quando a T5 landingar.

import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { EventRegistry } from '../../../shared/application/event-registry.js';
import type { HandlerDeEvento } from '../../../shared/application/event-registry.js';

/** Um handler de email e o evento que ele drena. */
export interface HandlerDeEmail {
  /** O nome canônico do evento (ex.: `users.user.created.v1`). */
  readonly eventName: string;
  /** O que o evento vira. */
  readonly handler: HandlerDeEvento;
}

/**
 * Os handlers de email — a lista que o `onModuleInit` registra.
 *
 * ⚠️ VAZIA nesta task: os handlers chegam na T5 do plano (um por evento).
 */
export const HANDLERS_DE_EMAIL: readonly HandlerDeEmail[] = [];

/**
 * REGISTRA os handlers no registro compartilhado.
 *
 * ⚠️ É uma FUNÇÃO, e não um método, de propósito: o `onModuleInit` é o
 * ponto de entrada do container, e a lista é uma CONSTANTE — uma função
 * pura deixa o mecanismo (registrar → publicar) testável sem subir o
 * container, e é ela que o spec mede.
 */
export function registraHandlersDeEmail(
  registro: EventRegistry,
  handlers: readonly HandlerDeEmail[] = HANDLERS_DE_EMAIL,
): void {
  for (const { eventName, handler } of handlers) {
    registro.registrar(eventName, handler);
  }
}

/**
 * O registrador dos handlers — roda no `onModuleInit` do módulo.
 */
@Injectable()
export class HandlersDeEmail implements OnModuleInit {
  constructor(@Inject(EventRegistry) private readonly registro: EventRegistry) {}

  onModuleInit(): void {
    registraHandlersDeEmail(this.registro);
  }
}
