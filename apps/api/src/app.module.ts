// apps/api/src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { AuditInfraModule } from './shared/audit/audit-infra.module.js';
import { IdempotencyInfraModule } from './shared/idempotency/idempotency-infra.module.js';
import { IdempotencyInterceptor } from './shared/idempotency/infrastructure/http/idempotency.interceptor.js';
import { PrismaModule } from './shared/infrastructure/prisma/prisma.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import {
  JANELA_LOGIN_MS,
  LIMITE_LOGIN_POR_MINUTO,
  foraDaRotaDeLogin,
  trackerDoLogin,
} from './modules/auth/infrastructure/http/throttle-do-login.js';
import {
  JANELA_ENVIO_MS,
  LIMITE_ENVIO_POR_HORA,
  foraDaRotaDeEnvio,
  trackerDoEnvio,
} from './modules/auth/infrastructure/http/throttle-do-envio.js';
import { ProfilesModule } from './modules/profiles/profiles.module.js';
import { TenancyModule } from './modules/tenancy/tenancy.module.js';
import { FeatureFlagsModule } from './modules/feature-flags/feature-flags.module.js';
import { MailModule } from './modules/mail/mail.module.js';

// pt-BR (2026-11-10): o `idempotency-key` entra na redação. A chave é do
// cliente e é PARTE da capacidade de replay (junto com o corpo e o ator) —
// um log que a traz em claro é um log que entrega a capacidade.
//
// ⚠️ A lista é EXPORTADA porque a afirmação "a chave não vai para o log"
// precisa de instrumento: o spec (`app.module.spec.ts`) aplica ESTES
// caminhos — e não uma cópia deles, que passaria verde com a redação
// quebrada aqui.
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["idempotency-key"]',
] as const;

/**
 * O serializador do REQUEST no access log — e a QUERY não vai nele.
 *
 * ⚠️ MEDIDO 2026-11-17 (revisão de segurança do PR #171): o
 * `pino-std-serializers` grava `req.url` (o request target **completo**, com a
 * query) e `req.query` (a query já parseada) em CADA request — e a
 * `REDACT_PATHS` só cobre header. Uma rota com filtro
 * (`GET /users?email=alguem@empresa.com`) punha o e-mail de outra pessoa no
 * log — e era exatamente o que o registro da recusa (que sanitiza o alvo)
 * dizia estar impedindo.
 *
 * ⚠️ O log é do SERVIDOR: o caminho (sem a query) e o método dizem qual
 * requisição foi — e o que a query carrega é do cliente (e pode ser um filtro,
 * um token ou o dado de outra pessoa).
 */
export const SERIALIZADOR_DO_REQUEST = (req: {
  method?: string;
  url?: string;
  headers?: Record<string, unknown>;
  remoteAddress?: string;
  remotePort?: number;
  id?: number;
}): Record<string, unknown> => ({
  method: req.method,
  url: (req.url ?? '').split('?')[0],
  headers: req.headers,
  remoteAddress: req.remoteAddress,
  remotePort: req.remotePort,
  id: req.id,
});

/**
 * O teto global de requisições, por IP, na janela de `JANELA_GLOBAL_MS`.
 *
 * pt-BR (2026-11-10 — conformidade do system design): o número é EXPORTADO
 * porque ele tem UM dono, e o dono é o código. O spec do e2e
 * (`16-health-sem-rate-limit.e2e.spec.ts`) importa este valor em vez de
 * escrevê-lo — o mesmo motivo de `LIMITE_LOGIN_POR_MINUTO`: com o número
 * duplicado no spec, baixar o limite no código deixa o teste verde mentindo.
 */
export const LIMITE_GLOBAL_POR_MINUTO = Number(process.env.THROTTLE_LIMIT ?? 100);

/** A janela do limite global, em milissegundos. */
export const JANELA_GLOBAL_MS = Number(process.env.THROTTLE_TTL_MS ?? 60_000);

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    // #72: rate-limit global. Default 100 req/min por IP (configurável via
    // THROTTLE_TTL_MS e THROTTLE_LIMIT).
    //
    // pt-BR (2026-11-10): este comentário afirmava que "health e outros
    // endpoints baratos usam @SkipThrottle() para não serem contados" — e
    // NÃO EXISTIA NENHUM `@SkipThrottle` no código. MEDIDO: a rota de health
    // recebia 429 do limite global (ver o spec
    // `16-health-sem-rate-limit.e2e.spec.ts`). A isenção agora é do
    // controller do health, e é a única: as outras rotas são contadas.
    ThrottlerModule.forRoot([
      {
        ttl: JANELA_GLOBAL_MS,
        limit: LIMITE_GLOBAL_POR_MINUTO,
      },
      // ⚠️ (issue #182, sec-N1-001) O SEGUNDO throttler — o do login.
      //
      // O `@Throttle` da rota de login usava a chave `'default'`, que é o
      // MESMO nome deste primeiro throttler: no `@nestjs/throttler@6.8.0` o
      // decorator SUBSTITUI o valor do módulo na rota (`routeOrClassLimit ??
      // namedThrottler.limit`), e não vira um bucket novo. MEDIDO com o guard
      // real: na rota de login, 1 IP + 200 e-mails diferentes → 200
      // requisições permitidas, com o teto global por IP em 100. O decorator
      // não restringia — REMOVIA a restrição.
      //
      // Com o throttler NOMEADO, os DOIS valem na rota de login: o global por
      // IP (100/min) e o de login por `(IP, e-mail)` (5/min). E o `skipIf`
      // garante que o bucket de login não conte as OUTRAS rotas — sem ele, o
      // teto de 5/min viraria um limite global de 5/min.
      {
        name: 'login',
        ttl: JANELA_LOGIN_MS,
        limit: LIMITE_LOGIN_POR_MINUTO,
        // ⚠️ O TRACKER é o `(IP, e-mail)` — e não o IP. O IP sozinho é o
        // teto global (que já existe, com nome `'default'`); a chave por
        // e-mail é o que segura o ataque de brute force contra UMA conta.
        getTracker: trackerDoLogin,
        skipIf: foraDaRotaDeLogin,
      },
      // ⚠️ (T10 — email transacional) O TERCEIRO throttler — o do ENVIO de
      // email. O global (100/min por IP) protege o servidor, e o do login
      // (5/min por `ip:email`) protege a SENHA — nenhum dos dois protege o
      // ENVIO, que é barato e por isso seria uma enxurrada de email na caixa
      // de uma pessoa. A chave é o par `(IP, destinatário)`.
      {
        name: 'envio',
        ttl: JANELA_ENVIO_MS,
        limit: LIMITE_ENVIO_POR_HORA,
        getTracker: trackerDoEnvio,
        skipIf: foraDaRotaDeEnvio,
      },
    ]),
    LoggerModule.forRoot(
      process.env.NODE_ENV === 'production'
        ? { pinoHttp: { redact: [...REDACT_PATHS], serializers: { req: SERIALIZADOR_DO_REQUEST } } }
        : {
            pinoHttp: {
              transport: { target: 'pino-pretty', options: { singleLine: true, colorize: true } },
              redact: [...REDACT_PATHS],
              serializers: { req: SERIALIZADOR_DO_REQUEST },
            },
          },
    ),
    PrismaModule,
    AuditInfraModule,
    // pt-BR (2026-11-10 — conformidade do system design): a idempotência de
    // escrita. O interceptor é GLOBAL (o `APP_INTERCEPTOR` abaixo), e ele só
    // age em POST que traz `Idempotency-Key` — sem o header, o pedido é
    // exatamente o que era.
    IdempotencyInfraModule,
    HealthModule,
    AuthModule,
    UsersModule,
    // pt-BR (#93.1 — RBAC, 2026-10-16): ProfilesModule (controllers admin
    // + use cases). UserProfileCacheService é singleton (registrado em
    // AuthModule e UsersModule também — Nest deduplica).
    ProfilesModule,
    // pt-BR (Fase 5 — tenancy): TenancyModule (rotas de convite +
    // TENANCY_USE_CASES). Já vem por transitividade de `UsersModule`, que o
    // importa para injetar o token.
    // ⚠️ MEDIDO 2026-10-18: a listagem aqui é REDUNDANTE, e o comentário que a
    // justificava antes ("listar aqui é o que registra o CONTROLLER, que o Nest
    // não herda pelo módulo intermediário") era FALSO. Tirando `TenancyModule`
    // desta lista, os cenários 10, 12 e 13 continuam 43/43 verdes — o Nest
    // registra os controllers de um módulo assim que ele é instanciado em
    // qualquer ponto do grafo, e `UsersModule` (importado na linha acima) já o
    // instancia. Ela fica pela mesma razão do `FeatureFlagsModule` abaixo: a
    // rota não deve depender de transitividade — se um dia `UsersModule`
    // deixar de importar o módulo de tenancy, as rotas de convite somem e
    // nenhuma spec do par acusaria.
    TenancyModule,
    // pt-BR (feature-flags): registra as rotas de `admin/feature-flags`.
    // ⚠️ MEDIDO 2026-10-18: esta linha é REDUNDANTE, e o comentário que a
    // justificava antes ("o Nest não herda o controller pelo módulo
    // intermediário") era FALSO. Tirando `FeatureFlagsModule` daqui, o e2e
    // `13-feature-flags` continua VERDE — o `TenancyModule` importa o
    // módulo pela aresta da porta (D13) e o `AppModule` importa o
    // `TenancyModule`, e o Nest registra os controllers de um módulo assim que
    // ele é instanciado em qualquer ponto do grafo.
    // ⚠️ O texto dizia "10/10" aqui. O número envelheceu sozinho: esta mesma
    // branch adicionou 3 testes ao cenário 13 depois da medição, e ele virou
    // 13/13 sem que ninguém voltasse nesta linha. Por isso não há contagem
    // nenhuma — quem precisar mede com o comando, e a contagem que importa
    // (todos verdes) é a que não envelhece.
    // Ela fica porque a rota NÃO deve depender da aresta D13: se um dia o
    // `TenancyModule` deixar de importar o módulo, `convidar` perde o guard e
    // a tela de admin perde a rota — e nenhuma spec desse par acusaria.
    FeatureFlagsModule,
    // pt-BR (2026-12-03): o BC de mail. Ele registra os handlers de email no
    // `EventRegistry` (preenchido em RUNTIME, no `onModuleInit`) — é o que
    // permite ao `shared` publicar eventos sem importar o `mail`.
    MailModule,
  ],
  // #72: registra ThrottlerGuard globalmente via APP_GUARD (injetado pelo
  // container do Nest, sem precisar instanciar manualmente no main.ts).
  //
  // pt-BR (2026-11-10 — conformidade do system design): o interceptor da
  // idempotência é global pelo mesmo motivo — a chave de idempotência é uma
  // propriedade do PEDIDO, não de uma rota. Ele só age quando o pedido traz
  // `Idempotency-Key`; sem o header, ele passa tudo direto.
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
export class AppModule {}
