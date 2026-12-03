// apps/api/src/modules/tenancy/infrastructure/http/tenancy-usuario.controller.ts
//
// pt-BR (2026-12-03): o DETALHE de UMA pessoa — a pessoa e as empresas que o
// ATOR pode ver.
//
//   GET /api/v1/users/:id/tenants → { id, nome, email, empresas: [...] }
//
// ⚠️ POR QUE UMA ROTA NOVA, e não o inventário (`GET /admin/tenancy`): o
// inventário é do bucket de SISTEMA e entrega a base INTEIRA — o nome e o
// e-mail de TODAS as contas. O dono da empresa não pode ler aquilo, e o
// filtro do lado do web (esconder a resposta) seria o filtro depois do dado.
//
// ⚠️ O ESCOPO É DO ATOR, e quem o decide é o `X-Tenant-Id`:
//   - SEM o header (o header manda `null`) → o bucket de SISTEMA → a pessoa
//     com TODAS as empresas dela (o administrador do SISTEMA);
//   - COM o header → o bucket DA EMPRESA → a pessoa e só as empresas dela
//     dentro daquela empresa (o DONO). O `JwtAuthGuard` exige membership
//     para o tenant do header, então o header é escopo VALIDADO.
//
// ⚠️ O PATH é `/users/:id/tenants` e a ROTA fica no módulo de TENANCY: o que
// ela devolve é o read model das memberships (a pessoa vista do lado das
// empresas), e o módulo de tenancy é o dono dele — o mesmo que o inventário,
// que já devolve `UsuarioComEmpresasDto`.
//
// ⚠️ `@RequirePermission` no HANDLER, e não na classe — o mesmo motivo das
// feature flags: handler novo sem o decorator continua ABERTO, porque o
// `PermissionsGuard` devolve `true` quando não há requisito.
//
// ⚠️ E O `@RequirePermission` NÃO é o portão: quem barra de fato é o
// `escopoDoAtorAdministrador`, dentro da use case (o bucket GLOBAL com
// `isAdmin`, OU o dono da empresa). O decorator é defense in depth e
// rastreabilidade — e é o que impede um `coordenador` (que tem `users.read`,
// e não `admin.manage-users`) de chegar à leitura.

import { Controller, Get, Inject, Param, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { UsuarioComEmpresasDto } from '@projeto/shared-types';

import { JwtAuthGuard } from '../../../auth/infrastructure/http/jwt-auth.guard.js';
import { PermissionsGuard } from '../../../profiles/infrastructure/http/guards/permissions.guard.js';
import { RequirePermission } from '../../../profiles/infrastructure/http/decorators/require-permission.decorator.js';
import { atorDe, type ReqComAtor } from '../../../../shared/auth/eh-administrador-de-sistema.js';
import { TENANCY_USE_CASES, TenancyUseCases } from '../../application/tenancy.use-cases.js';
import { UserNotFoundException } from '../../../users/domain/exceptions/user.exceptions.js';

@ApiTags('tenancy')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class TenancyUsuarioController {
  constructor(
    // pt-BR (#97): `@Inject` EXPLÍCITO — `tsx` (esbuild) não emite
    // `design:paramtypes`, então sem o token o Nest passa `undefined` e a rota
    // morre com 500 no PRIMEIRO request. Mesmo motivo dos outros controllers.
    @Inject(TENANCY_USE_CASES) private readonly useCases: TenancyUseCases,
  ) {}

  @Get('users/:id/tenants')
  @RequirePermission('admin.manage-users')
  @ApiOperation({
    summary: 'O detalhe de uma pessoa: as empresas dela no escopo de quem pede',
  })
  @ApiResponse({ status: 200, description: 'A pessoa e as empresas visíveis no escopo do ator' })
  @ApiResponse({ status: 400, description: 'id que não é um UUID v7' })
  @ApiResponse({ status: 401, description: 'Sem token (ou token expirado)' })
  @ApiResponse({ status: 403, description: 'Quem não administra nada neste escopo' })
  @ApiResponse({ status: 404, description: 'Pessoa que não existe no escopo pedido' })
  async detalhe(@Req() req: ReqComAtor, @Param('id') id: string): Promise<UsuarioComEmpresasDto> {
    const pessoa = await this.useCases.detalharUsuario(atorDe(req), id);
    // ⚠️ `null` é "a pessoa não existe NO ESCOPO PEDIDO" — e o status é 404,
    // não 403: um 403 confirmaria que a pessoa EXISTE em outra empresa, e a
    // resposta não precisa carregar essa informação.
    if (pessoa === null) throw new UserNotFoundException(id);
    return pessoa;
  }
}
