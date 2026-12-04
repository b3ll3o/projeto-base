// apps/api/src/modules/mail/application/handlers-de-email.ts
//
// O REGISTRO dos handlers de email — preenchido em RUNTIME.
//
// ⚠️ POR QUE O REGISTRO É PREENCHIDO EM RUNTIME E NÃO POR IMPORT ESTÁTICO:
//
// o `shared` (onde vive o `EventRegistry`) NÃO pode importar o BC de mail:
// a dependência aponta para dentro (`mail` → `shared`), e nunca o
// contrário. Se o registro fosse uma lista escrita no fonte, o `shared`
// passaria a conhecer os handlers do `mail`.
//
// Por isso o `mail` é quem REGISTRA, e o registro acontece no
// `onModuleInit` — depois que o container subiu.
//
// ⚠️ POR QUE A LISTA É UMA FUNÇÃO (e não uma constante): três dos sete
// handlers — os de PERFIL — precisam do port de destinatário para resolver
// o gerente da empresa. E o registro guarda FUNÇÕES (não classes), porque
// o `EventRegistry` não sabe instanciar nada.
//
// ⚠️ MEDIDO 2026-12-03: a primeira versão passava o port por um
// LOCALIZADOR de módulo (uma variável global com o port "em vigor"), e
// isso é o que o `ponytail` e a revisão chamam de service locator: o
// estado global atravessa os testes (uma spec que vincula o port deixa o
// vínculo para a spec seguinte), e o erro de "port não vinculado" aparece
// LONGE da causa. O port agora entra por parâmetros, e o módulo é quem o
// amarra.

import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { EventRegistry } from '../../../shared/application/event-registry.js';
import type { HandlerDeEvento } from '../../../shared/application/event-registry.js';
import { handlerDeUsuarioCriado } from './handlers/user-created.handler.js';
import { handlerDeUsuarioAtualizado } from './handlers/user-updated.handler.js';
import { handlerDeUsuarioExcluido } from './handlers/user-deleted.handler.js';
import { handlerDeUsuarioRestaurado } from './handlers/user-restored.handler.js';
import { handlerDePerfilCriado } from './handlers/profile-created.handler.js';
import { handlerDePerfilAtualizado } from './handlers/profile-updated.handler.js';
import { handlerDePerfilExcluido } from './handlers/profile-deleted.handler.js';
import { handlerDeLoginEmDispositivoNovo } from './handlers/login-em-dispositivo-novo.handler.js';
import { handlerDeContaBloqueada } from './handlers/conta-bloqueada.handler.js';
import { DESTINATARIO_PORT } from '../domain/ports/destinatario.port.js';
import type { DestinatarioPort } from '../domain/ports/destinatario.port.js';

/** Um handler de email e o evento que ele drena. */
export interface HandlerDeEmail {
  /** O nome canônico do evento (ex.: `users.user.created.v2`). */
  readonly eventName: string;
  /** O que o evento vira. */
  readonly handler: HandlerDeEvento;
}

/**
 * Os handlers de email — um por evento.
 *
 * ⚠️ O NOME DO EVENTO É REPETIDO AQUI E NO EVENTO — e é de propósito: o
 * `eventName` do evento é um LITERAL dentro da classe (é o que o gate ED1
 * mede), e o registro precisa do MESMO literal. Um `const` compartilhado
 * exigiria que o evento importasse o `application` do mail — e a
 * dependência aponta para dentro.
 *
 * @param destinatario o port que resolve o gerente da empresa — usado pelos
 * três handlers de perfil.
 */
export function handlersDeEmail(destinatario: DestinatarioPort): readonly HandlerDeEmail[] {
  return [
    { eventName: 'users.user.created.v2', handler: handlerDeUsuarioCriado },
    { eventName: 'users.user.updated.v2', handler: handlerDeUsuarioAtualizado },
    { eventName: 'users.user.deleted.v2', handler: handlerDeUsuarioExcluido },
    { eventName: 'users.user.restored.v2', handler: handlerDeUsuarioRestaurado },
    {
      eventName: 'profiles.profile.created.v2',
      handler: (evento) => handlerDePerfilCriado(evento, destinatario),
    },
    {
      eventName: 'profiles.profile.updated.v2',
      handler: (evento) => handlerDePerfilAtualizado(evento, destinatario),
    },
    {
      eventName: 'profiles.profile.deleted.v2',
      handler: (evento) => handlerDePerfilExcluido(evento, destinatario),
    },
    // Os dois de AUTENTICAÇÃO: o destinatário é a PESSOA (o e-mail vem do
    // evento), e por isso eles não precisam do port de destinatário.
    { eventName: 'auth.login.em-dispositivo-novo.v1', handler: handlerDeLoginEmDispositivoNovo },
    { eventName: 'auth.conta.bloqueada.v1', handler: handlerDeContaBloqueada },
  ];
}

/**
 * REGISTRA os handlers no registro compartilhado.
 *
 * ⚠️ É uma FUNÇÃO, e não um método, de propósito: o `onModuleInit` é o
 * ponto de entrada do container, e a lista é montada ali — uma função pura
 * deixa o mecanismo (registrar → publicar) testável sem subir o container,
 * e é ela que o spec mede.
 */
export function registraHandlersDeEmail(
  registro: EventRegistry,
  handlers: readonly HandlerDeEmail[],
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
  constructor(
    @Inject(EventRegistry) private readonly registro: EventRegistry,
    @Inject(DESTINATARIO_PORT) private readonly destinatario: DestinatarioPort,
  ) {}

  onModuleInit(): void {
    registraHandlersDeEmail(this.registro, handlersDeEmail(this.destinatario));
  }
}
