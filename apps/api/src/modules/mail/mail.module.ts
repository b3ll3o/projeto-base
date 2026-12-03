// apps/api/src/modules/mail/mail.module.ts
//
// O módulo do bounded context de mail.
//
// ⚠️ O QUE ESTE MÓDULO AINDA NÃO FAZ:
//
// os ADAPTADERS das 4 portas (SMTP, fila, destinatário e outbox) NÃO são
// implementados aqui — o SMTP é da T7 do plano e o Prisma da T5. Este módulo
// declara os TOKENS das portas (que vivem nos arquivos de `domain/ports/`) e
// registra os handlers de email.
//
// ⚠️ POR QUE AS PORTAS NÃO SÃO EXPORTADAS AINDA:
//
// o Nest valida na hora do boot que todo token exportado tem um provider no
// módulo (ou num módulo importado) — exportar um token sem provider é um
// `UnknownExportException` no boot. Como os adapters chegam na T5/T7, exportar
// as portas agora quebraria a aplicação. Quando os adapters existirem, as
// 4 linhas de `providers` entram aqui, e as 4 portas saem em `exports`.
//
// ⚠️ O `EventsModule` entra pelo `onModuleInit` do `HandlersDeEmail`: é ele
// que registra os handlers no `EventRegistry` — e o registro PREENCHIDO EM
// RUNTIME é o que permite ao `shared` não importar o `mail`.

import { Module } from '@nestjs/common';
import { EventsModule } from '../../shared/infrastructure/events/events.module.js';
import { HandlersDeEmail } from './application/handlers-de-email.js';

@Module({
  imports: [EventsModule],
  providers: [HandlersDeEmail],
  exports: [],
})
export class MailModule {}
