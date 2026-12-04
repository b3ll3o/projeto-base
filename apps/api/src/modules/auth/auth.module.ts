// apps/api/src/modules/auth/auth.module.ts
//
// AuthModule — desde da autenticação (BC Auth).
//
// ── O QUE ESTE MÓDULO EXPORTE, E POR QUE ISSO IMPORTA ──────────────────────
//
// `JwtAuthGuard` e `TOKEN_ISSUER_PORT`. O `UsersModule` importa o
// `AuthModule` para RESOLVER o guard em `@UseGuards(JwtAuthGuard)` no
// `UsersController`.
//
// A direção da aresta é `users → auth`, e nunca o contrário. Se o
// `UsersController` importasse o ARQUIVO do guard direto
// (`../../../auth/infrastructure/http/jwt-auth.guard.js`), o módulo `auth`
// continuaria importando `users/` (para `PASSWORD_HASHER_PORT` e
// `USER_REPOSITORY_PORT`) e o par formaria um ciclo de import ES — que em
// ESM não falha "às vezes": executa o módulo parcialmente inicializado e a
// classe exportada no momento do acesso é `undefined`. Por isso o guard é
// resolvido pelo CONTAINER (module + DI), não por caminho de arquivo.
//
// ── `AUTH_GUARD_SLOT` ───────────────────────────────────────────────────────
//
// O guard é provider do AuthModule e tem dois nomes: a classe
// (`JwtAuthGuard`, que é o que `@UseGuards` pede) e um token estável
// (`AUTH_GUARD_SLOT`). O token existe para que o binding do guard NÃO
// mude de forma quando ele for substituído — um consumidor que importasse
// o símbolo diretamente passaria a acoplar na implementação. Quem escreve
// `@UseGuards(...)` usa a classe; quem registra provider usa o slot.
//
// ── `JWT_SECRET` SEM DEFAULT ────────────────────────────────────────────────
//
// `JwtTokenService` (em `infrastructure/security/`) lê `JWT_SECRET` no
// CONSTRUTOR e lança quando ausente — ou seja, o boot aborta na
// instanciação do provider, e não no primeiro login. Um default embutido no
// repositório seria um segredo que ninguém rotaciona e que vaza no
// `git log`. Os testes recebem um valor via `test.env` no
// `vitest.config.ts` — credencial DE TESTE, não de produção.

import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { EventsModule } from '../../shared/infrastructure/events/events.module.js';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

import { AuthUseCases, AUTH_USE_CASES } from './application/auth-use-cases.js';
import { AuthController } from './infrastructure/http/auth.controller.js';
import { JwtAuthGuard } from './infrastructure/http/jwt-auth.guard.js';
import { JwtTokenService } from './infrastructure/security/jwt-token.service.js';
import { Argon2PasswordHasher } from './infrastructure/security/argon2-password-hasher.js';
import { PrismaRefreshTokenRepository } from './infrastructure/persistence/prisma-refresh-token.repository.js';
import { PrismaDispositivoRepository } from './infrastructure/persistence/prisma-dispositivo.repository.js';
import { DISPOSITIVO_PORT } from './domain/ports/dispositivo.port.js';
import { PrismaPasswordResetTokenRepository } from './infrastructure/persistence/prisma-password-reset-token.repository.js';
import { PASSWORD_RESET_TOKEN_PORT } from './domain/ports/password-reset-token.port.js';
import { PrismaLimiteDeEnvioRepository } from './infrastructure/persistence/prisma-limite-de-envio.repository.js';
import { LIMITE_DE_ENVIO_PORT } from './domain/ports/limite-de-envio.port.js';
import { TOKEN_ISSUER_PORT } from './domain/ports/token-issuer.port.js';
import { REFRESH_TOKEN_REPOSITORY_PORT } from './domain/ports/refresh-token-repository.port.js';
import { LOGIN_LOCKOUT_PORT } from './domain/ports/login-lockout.port.js';
import { PrismaLoginLockoutRepository } from './infrastructure/persistence/prisma-login-lockout.repository.js';
import { PASSWORD_HASHER_PORT } from '../users/domain/ports/password-hasher.port.js';
import { PrismaPersistenceModule } from '../users/infrastructure/prisma-persistence.module.js';
import { PrismaModule } from '../../shared/infrastructure/prisma/prisma.module.js';
import { UserProfileCacheService } from '../../shared/infrastructure/security/user-profile-cache.service.js';

/**
 * Token estável do guard de autenticação.
 *
 * Provider e exportado com este nome; a classe `JwtAuthGuard` é o mesmo
 * objeto. Ver a nota "AUTH_GUARD_SLOT" no topo.
 */
export const AUTH_GUARD_SLOT = JwtAuthGuard;

@Module({
  imports: [
    ConfigModule,
    // pt-BR: `JwtService` sem segredo aqui — o segredo é repassado por
    // CHAMADA no `JwtTokenService`, que o lê no construtor. Assim a recusa
    // do boot acontece na instanciação do provider, que é anterior a
    // qualquer request, em vez de no primeiro login.
    JwtModule.register({}),
    // `auth → users`: só a DIREÇÃO certa (port + repositório implementados
    // pelos use cases de auth, registrados aqui).
    PrismaPersistenceModule,
    // ⚠️ (T9 — email transacional) O `MailModule` entra pelo PORT das
    // pendências de email (o login enfileira o aviso de dispositivo novo e
    // o de conta bloqueada), e o `EventsModule` pelo PUBLICADOR (o mesmo
    // registro que o `users` usa).
    MailModule,
    EventsModule,
    // pt-BR: `PrismaModule` é `@Global()`, mas "global" quer dizer "não
    // precisa ser importado por quem consome" — NÃO "existe sozinho".
    // Se o `AuthModule` for a raiz do grafo (como nos specs de DI, que não
    // sobrem o `AppModule`), sem esta linha o `PrismaUserRepository`
    // recebe `PrismaService` como `undefined`.
    PrismaModule,
  ],
  controllers: [AuthController],
  providers: [
    // pt-BR: `@Inject(TOKEN)` explícito em todo provider cujo parâmetro é
    // interface. `tsx` (esbuild) não emite `design:paramtypes`, então sem
    // o token o Nest resolve `undefined` e o defeito só se manifesta em
    // dev, no primeiro request.
    { provide: AUTH_USE_CASES, useClass: AuthUseCases },
    { provide: TOKEN_ISSUER_PORT, useClass: JwtTokenService },
    { provide: PASSWORD_HASHER_PORT, useClass: Argon2PasswordHasher },
    // ⚠️ (#132) O REGISTRO de refresh tokens. O binding mora AQUI (e não no
    // `PrismaPersistenceModule`, que é do BC `users`) — é o mesmo padrão do
    // `feature-flags`: o adapter é do BC que o consome.
    { provide: REFRESH_TOKEN_REPOSITORY_PORT, useClass: PrismaRefreshTokenRepository },
    // ⚠️ (T9) Os DISPOSITIVOS conhecidos — a base do "login em dispositivo
    // novo". O binding mora AQUI (o adapter é do BC que o consome).
    { provide: DISPOSITIVO_PORT, useClass: PrismaDispositivoRepository },
    // ⚠️ (T10 — email transacional) Os TOKENS de recuperação de senha e o
    // LIMITE de envio por destinatário.
    { provide: PASSWORD_RESET_TOKEN_PORT, useClass: PrismaPasswordResetTokenRepository },
    { provide: LIMITE_DE_ENVIO_PORT, useClass: PrismaLimiteDeEnvioRepository },
    // ⚠️ (#182) O CONTADOR de tentativas de login por conta. O binding mora
    // AQUI pelo mesmo motivo do registro de refresh tokens: o adapter é do
    // BC que o consome.
    { provide: LOGIN_LOCKOUT_PORT, useClass: PrismaLoginLockoutRepository },
    { provide: AUTH_GUARD_SLOT, useClass: JwtAuthGuard },
    // pt-BR (#97): DONO do cache. O `JwtAuthGuard` (que LÊ) mora aqui e as
    // use cases de ProfilesModule (que INVALIDAM) precisam ser a MESMA
    // instância — senão `invalidateAll()` não limpa o Map que o guard lê e
    // uma permissão revogada continua valendo até o TTL (5s). Provider não
    // é singleton por definição: cada `providers: [X]` cria uma instância.
    // Por isso os outros módulos importam este e não redeclaram.
    UserProfileCacheService,
  ],
  exports: [
    AUTH_GUARD_SLOT,
    TOKEN_ISSUER_PORT,
    AUTH_USE_CASES,
    PASSWORD_HASHER_PORT,
    // ⚠️ (revisão do PR #208) O limite por destinatário é do `tenancy`
    // também: o convite manda email para o mesmo destinatário.
    LIMITE_DE_ENVIO_PORT,
    UserProfileCacheService,
  ],
})
export class AuthModule {}
