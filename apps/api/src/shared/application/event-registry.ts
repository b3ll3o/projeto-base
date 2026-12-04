// apps/api/src/shared/application/event-registry.ts
//
// O REGISTRO de handlers de evento, por `eventName`.
//
// ⚠️ POR QUE O REGISTRO EXISTE E NÃO UM `import` ESTÁTICO:
//
// o `shared` NÃO pode importar `mail` (o caminho da dependência aponta para
// dentro: `mail` → `shared`, nunca o contrário). Se o registro fosse uma
// lista escrita no fonte, o `shared` teria que conhecer os handlers do BC de
// email — e a dependência viraria `shared` → `mail`.
//
// Por isso o registro é PREENCHIDO EM RUNTIME: o módulo de mail, no
// `onModuleInit`, registra o handler de cada evento. O `shared` continua sem
// saber que o `mail` existe.
//
// ⚠️ ESTE ARQUIVO NÃO TEM NADA DE FRAMEWORK.
//
// ele é TypeScript puro de propósito: o `shared` é a camada que os bounded
// contexts importam, e um `shared` que dependesse de `@nestjs/common`
// arrastaria o framework para dentro de todo mundo.

import type { DomainEvent } from '../domain/domain-event.js';
import type { PendingEmail } from '../domain/pending-email.js';

/**
 * O handler de um evento: recebe o evento e devolve o que ele virou.
 *
 * ⚠️ PODE SER ASSÍNCRONO. O publicador é assíncrono (o port
 * `EventPublisherPort`), e é isso que permite gravar a linha da outbox na
 * ⚠️ POR QUE O HANDLER NÃO RECEBE A TRANSAÇÃO DA MUTAÇÃO (MEDIDO
 * 2026-12-03): no instante em que o use case publica o evento, a
 * transação da mutação AINDA NÃO EXISTE — é o `save()`, chamado DEPOIS da
 * publicação, que a abre. Passar uma transação pelo handler seria passar
 * uma que não existe. A leitura de que o handler precisa (os gerentes da
 * empresa, no evento de perfil) é uma LEITURA COM ESCOPO, e o adapter
 * dela abre a própria transação no escopo da empresa.
 */
export type HandlerDeEvento<TEvento extends DomainEvent = DomainEvent> = (
  evento: TEvento,
) => PendingEmail[] | Promise<PendingEmail[]>;

/**
 * O handler COMO O REGISTRO O GUARDA.
 *
 * ⚠️ MEDIDO 2026-12-03 (achado da revisão do T4): o registro precisa
 * aceitar um handler tipado com a CLASSE CONCRETA do evento, e o TypeScript
 * recusava (`TS2345: Property 'version' is missing in type 'DomainEvent'`).
 *
 * O motivo é a VARIÂNCIA: `DomainEvent` não declara `version`, e um
 * `UserCreatedEvent` declara. Um handler `(e: UserCreatedEvent) => ...` é
 * mais ESTREITO que `(e: DomainEvent) => ...`, e a interface do registro
 * exigia o segundo.
 *
 * A saída é o `unknown` do tipo do handler guardado: quem registra é o
 * módulo de mail, que sabe qual evento é — e o gate `check-event-driven`
 * mede o uso da CLASSE, não a tipagem.
 */
export type HandlerRegistrado = (evento: never) => PendingEmail[] | Promise<PendingEmail[]>;

/**
 * O registro: `eventName` → os handlers que reagem a ele.
 *
 * ⚠️ Um mesmo `eventName` pode ter MAIS DE UM handler — e o resultado é a
 * concatenação dos resultados, na ordem do registro.
 */
export class EventRegistry {
  readonly #handlers = new Map<string, HandlerRegistrado[]>();

  /**
   * Registra um handler para o `eventName`.
   *
   * @param eventName o nome canônico do evento (ex.: `users.user.created.v2`)
   * @param handler o que o evento vira (o `PendingEmail[]`)
   */
  registrar<TEvento extends DomainEvent>(
    eventName: string,
    handler: HandlerDeEvento<TEvento>,
  ): void {
    const existentes = this.#handlers.get(eventName) ?? [];
    // O `as` é o que o tipo do registro aceita: o handler guardado é
    // guardado como `HandlerRegistrado`, e o `never` do parâmetro é o
    // "qualquer handler serve" — a checagem é do REGISTRAR, não do
    // GUARDAR (ver a nota do tipo).
    this.#handlers.set(eventName, [...existentes, handler as HandlerRegistrado]);
  }

  /**
   * Publica os eventos e devolve tudo o que os handlers produziram.
   *
   * ⚠️ Um evento SEM handler não é erro: devolve `[]` e a publicação segue.
   * Nem todo evento de domínio vira email — e um email que ninguém pediu
   * não pode derrubar a mutação de negócio.
   *
   * ⚠️ Um handler que LANÇA propaga a exceção. O email é parte do efeito
   * colateral da mutação (ED8): se ele falha, a mutação falha — e nenhum
   * commit parcial acontece.
   */
  async publicar(eventos: DomainEvent[]): Promise<PendingEmail[]> {
    const pendentes: PendingEmail[] = [];
    for (const evento of eventos) {
      const handlers = this.#handlers.get(evento.eventName) ?? [];
      for (const handler of handlers) {
        pendentes.push(...(await (handler as HandlerDeEvento)(evento)));
      }
    }
    return pendentes;
  }
}
