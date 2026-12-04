// apps/api/src/modules/auth/domain/events/login-em-dispositivo-novo.event.ts
//
// pt-BR (T9 — email transacional, 2026-12-03): o login de um dispositivo
// novo.
//
// ⚠️ POR QUE O EVENTO EXISTE: a pessoa recebe um aviso quando a conta dela
// é acessada de um dispositivo que ela não reconhece. E o que decide se o
// dispositivo é "novo" é a BASE (`user_devices`), que não existia.
//
// ⚠️ POR QUE O `eventName` É `auth.login-em-dispositivo-novo.v1`: o prefixo
// vem do CAMINHO do arquivo (`auth/domain/events/` → `auth.`), e o `vN` é o
// que permite evoluir o contrato sem quebrar quem consome (ED1).
//
// ⚠️ ED7: nenhum campo cujo nome case `/senha|password|token|secret|
// credential|jwt/i` — o gate mede o NOME do campo declarado, e o `dispositivo`
// é o user-agent (que é fingerprint de navegador, e por isso vai
// **encurtado**).

import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

export class LoginEmDispositivoNovoEvent implements DomainEvent {
  readonly eventName = 'auth.login.em-dispositivo-novo.v1';
  readonly occurredAt: Date;
  /** O id da pessoa — o agregado que o evento descreve. */
  readonly aggregateId: string;
  /** A VERSÃO do agregado — todo evento de domínio a carrega. */
  readonly version: number;
  /** O e-mail da pessoa — o destinatário do email. */
  readonly email: string;
  /** O nome da pessoa — o que o email chama. */
  readonly nome: string;
  /**
   * O DISPOSITIVO, como a pessoa reconheceria.
   *
   * ⚠️ É o user-agent **encurtado** (e ele é fingerprint de navegador — dado
   * pessoal). O completo não entra no evento: ele é longo, e o email não
   * precisa dele.
   */
  readonly dispositivo: string;

  constructor(
    aggregateId: string,
    version: number,
    email: string,
    nome: string,
    dispositivo: string,
    occurredAt: Date,
  ) {
    this.aggregateId = aggregateId;
    this.version = version;
    this.email = email;
    this.nome = nome;
    this.dispositivo = dispositivo;
    this.occurredAt = occurredAt;
  }
}
