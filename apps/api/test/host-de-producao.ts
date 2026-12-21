import { existsSync } from 'node:fs';

/**
 * Marcador do host de produção (issue #234): o override de compose que só a
 * VPS tem, e que o deploy e o `infra/vps/garante-no-ar.sh` usam por default.
 * A guarda falha ABERTA sem ele — a VPS precisa deste arquivo.
 */
export const MARCADOR_DE_PRODUCAO = '/etc/projeto-base/docker-compose.vps.yml';

/**
 * Recusa subir container de teste no host de produção.
 *
 * Motivo (issue #234): em 2026-10-18 uma suíte rodou na VPS e foi interrompida;
 * 4 containers do Testcontainers ficaram vazados por 59 dias, cada um com um
 * `docker exec` de healthcheck a cada 250 ms.
 *
 * `TESTCONTAINERS_NA_VPS=1` é o escape, e só `1` escapa.
 */
export function recusarHostDeProducao(
  env: NodeJS.ProcessEnv = process.env,
  marcador: string = MARCADOR_DE_PRODUCAO,
): void {
  if (!existsSync(marcador) || env.TESTCONTAINERS_NA_VPS === '1') return;
  throw new Error(
    `Recusando subir container de teste: ${marcador} existe, então este é o host de produção. ` +
      'Rode a suíte na sua máquina ou no CI. Para forçar aqui, defina TESTCONTAINERS_NA_VPS=1. ' +
      'Ver docs/runbooks/deploy-vps-monitoramento.md.',
  );
}
