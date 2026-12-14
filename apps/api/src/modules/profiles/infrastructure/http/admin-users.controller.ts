// apps/api/src/modules/profiles/infrastructure/http/admin-users.controller.ts
//
// pt-BR (#93.1 — RBAC, 2026-10-16): atribuir/limpar profile de um
// user. Montado em /api/v1/admin/users/:id/profile.

import { Body, Controller, Inject, Param, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/jwt-auth.guard.js';
import { PermissionsGuard } from './guards/permissions.guard.js';
import { RequirePermission } from './decorators/require-permission.decorator.js';
import { UserProfileUseCases } from '../../application/profiles.use-cases.js';
import { ZodValidationPipe } from '../../../../shared/infrastructure/http/zod-validation.pipe.js';
import { atorDe, type ReqComAtor } from '../../../../shared/auth/eh-administrador-de-sistema.js';
import { AtribuirPerfilSchema, type AtribuirPerfilDto } from './profiles.schemas.js';
import { AuditContextStore } from '../../../../shared/audit/shared/audit-context-store.js';
import { AuditContext } from '../../../../shared/audit/domain/audit-context.vo.js';
import { traceIdDe } from '../../../../shared/infrastructure/http/trace-id.js';

// ⚠️ `@ApiBearerAuth()` NA CLASSE, e não em cada handler: no documento
// OpenAPI a rota protegida é a que declara `security`, e a rota PÚBLICA é a
// ÚNICA que não declara (o inverso disso é defeito medido: uma rota com
// guard e sem `security` sai pública no contrato).
//
// ⚠️ Aqui todas as rotas são protegidas — não há uma pública neste
// controller — então o decorator na CLASSE é o que fecha a classe: uma rota
// NOVA herda a proteção do contrato, em vez de depender de alguém lembrar
// de declarar o decorator no handler.
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiTags('admin-users')
@Controller('admin/users')
export class AdminUsersController {
  constructor(
    // pt-BR (#97): `@Inject` EXPLÍCITO — `tsx` (esbuild) não emite
    // `design:paramtypes`, então sem o token o Nest passa `undefined` e a rota
    // morre com 500 no primeiro request (MEDIDO 2026-10-16, cenário e2e 10).
    @Inject(UserProfileUseCases) private readonly useCases: UserProfileUseCases,
  ) {}

  @Put(':id/profile')
  @ApiOperation({ summary: 'Vestir um perfil em um usuário' })
  // ⚠️ O 200 vem EXPLÍCITO junto do 400: declarar só uma resposta de erro
  // substitui a default do NestJS e a resposta de sucesso some do documento.
  @ApiResponse({ status: 200, description: 'Perfil atribuído' })
  @ApiResponse({
    status: 400,
    description: 'Payload inválido, ou `profileId` ausente dentro da empresa',
  })
  @RequirePermission('admin.manage-users')
  async atribuirProfile(
    @Param('id') userId: string,
    // ⚠️ (issue #185, code-N1-003) O corpo passa pelo Zod: `profileId` fora
    // de `string | null` (ou ausente) é 400 VALIDATION_ERROR, e não uma
    // exceção do VO no meio da rota.
    @Body(new ZodValidationPipe(AtribuirPerfilSchema)) body: AtribuirPerfilDto,
    // O `id` é o do request no Fastify — é dele (ou do span) que sai o
    // `correlationId` da auditoria.
    @Req() req: ReqComAtor & { id?: string },
  ): Promise<{ ok: true }> {
    // ⚠️ O `?? null`: a AUSÊNCIA do `profileId` é o mesmo que `null` (o usuário
    // fica sem perfil) — e o schema aceita as duas formas.
    const ator = atorDe(req);
    // ⚠️ A troca de perfil é uma MUDANÇA DE PRIVILÉGIO, e a trilha dela é
    // gravada pelo repositório do usuário — que lê o `AuditContext` do escopo.
    // Sem o `run`, a escrita da trilha lança `AuditContextMissingError` e a
    // rota responde 500 (MEDIDO no cenário e2e 10).
    await AuditContextStore.run(
      new AuditContext({
        actorId: ator.userId,
        correlationId: traceIdDe(req),
        source: 'http',
        timestamp: new Date(),
        tenantId: ator.tenantId,
      }),
      () => this.useCases.atribuirProfileAoUser(userId, body.profileId ?? null, ator),
    );
    return { ok: true };
  }
}
