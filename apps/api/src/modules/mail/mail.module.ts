// apps/api/src/modules/mail/mail.module.ts
//
// O módulo do bounded context de mail.
//
// ⚠️ O QUE ESTE MÓDULO AINDA NÃO FAZ:
//
// o transporte (SMTP) é da T7 do plano e a FILA (BullMQ) é da T8. Este módulo
// declara o que já existe: os adapters Prisma do destinatário e da outbox, e
// o registro dos handlers.
//
// ⚠️ POR QUE AS PORTAS AGORA SÃO EXPORTADAS: o Nest valida no boot que todo
// token exportado tem um provider no módulo (ou num módulo importado) — e
// exportar um token sem provider é um `UnknownExportException` no boot. Os
// adapters chegaram (T5b), então exportar é seguro.
//
// ⚠️ POR QUE O `EventsModule` ENTRA: é ele que registra os handlers no
// `onModuleInit` — e o registro PREENCHIDO EM RUNTIME é o que permite ao
// `shared` não importar o `mail`.

import { Module } from '@nestjs/common';
import { EventsModule } from '../../shared/infrastructure/events/events.module.js';
import { HandlersDeEmail } from './application/handlers-de-email.js';
import { DESTINATARIO_PORT } from './domain/ports/destinatario.port.js';
import { OUTBOX_DE_EMAIL_PORT } from './domain/ports/outbox-de-email.port.js';
import { PrismaDestinatarioRepository } from './infrastructure/persistence/prisma-destinatario.repository.js';
import { PrismaOutboxDeEmailRepository } from './infrastructure/persistence/prisma-outbox-de-email.repository.js';

@Module({
  imports: [EventsModule],
  providers: [
    HandlersDeEmail,
    // O `useExisting` (e não `useClass`) é o que garante que a classe e o
    // token são a MESMA instância — o `HandlersDeEmail` injeta o token, e
    // um `useClass` criaria uma segunda instância do adapter.
    PrismaDestinatarioRepository,
    {
      provide: DESTINATARIO_PORT,
      useExisting: PrismaDestinatarioRepository,
    },
    PrismaOutboxDeEmailRepository,
    {
      provide: OUTBOX_DE_EMAIL_PORT,
      useExisting: PrismaOutboxDeEmailRepository,
    },
  ],
  exports: [DESTINATARIO_PORT, OUTBOX_DE_EMAIL_PORT],
})
export class MailModule {}
