// tooling/scripts/compose-homologacao-no-ar.spec.ts
//
// pt-BR: regressão do incidente de 2026-12-09/10 (homologação fora do ar por
// ~2 dias). O `docker compose up -d` abortava com `dependency failed to start:
// container projeto-base-api is unhealthy`, o `web` ficava em `Created` e o
// nginx devolvia 502. A causa era a espera do Compose (~43 s) menor que o boot
// real da `api` (~155 s, migrate + prepara-papeis).
//
// Três invariantes, medidas no render de `docker compose config`:
//
//   1. `start_period` do healthcheck da `api` = 240 s. O valor é fixo, e não um
//      piso: se o boot medido crescer, o novo valor tem que ser escrito aqui
//      junto com a medição — um `>= 240` aceitaria `1h` sem ninguém decidir.
//   2. healthcheck do `worker` DESABILITADO — ele usa a imagem da `api` e
//      herdava o probe HTTP dela; não serve HTTP e ficava `unhealthy` para
//      sempre.
//   3. `web` continua dependendo da `api` com `service_healthy` (a ordem que
//      o `start_period` da invariante 1 precisa proteger).

import { execFileSync } from 'node:child_process';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = new URL('../..', import.meta.url).pathname;

const VALOR_CANARIO = 'CANARIO_NAO_E_UM_SEGREDO_REAL';

// O render materializa o `env_file` em texto claro e o vitest imprime o
// `+ Received:` quando um `expect` falha — sem a máscara, um teste vermelho
// vazaria segredo no log do CI. Mesma forma de
// `compose-observability-profile.spec.ts`.
function mascaraSegredos(render: string): string {
  return render.replace(
    /^(\s*)(-\s*)?([A-Z][A-Z0-9_]*)([:=]).*$/gm,
    (_todo, indent, traco, chave, sep) => `${indent}${traco ?? ''}${chave}${sep}<oculto>`,
  );
}

function composeConfig(): string {
  const envFile = `${REPO_ROOT}.env.production`;
  const existia = existsSync(envFile);
  if (!existia)
    writeFileSync(envFile, `GF_SECURITY_ADMIN_PASSWORD=${VALOR_CANARIO}\n`, { mode: 0o600 });
  try {
    return mascaraSegredos(
      execFileSync('docker', ['compose', 'config'], {
        cwd: REPO_ROOT,
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          POSTGRES_PASSWORD: 'test-fixture-not-real',
          DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
          JWT_SECRET: undefined,
          COMPOSE_DISABLE_ENV_FILE: '1',
          // Canário do dente da máscara: `POSTGRES_USER` é interpolada no bloco
          // `environment:` do `postgres`, que existe no render SEM profile (o
          // `GF_SECURITY_ADMIN_USER` só entra com `--profile observability`).
          POSTGRES_USER: VALOR_CANARIO,
        },
      }),
    );
  } finally {
    if (!existia) {
      try {
        unlinkSync(envFile);
      } catch {
        /* já removido */
      }
    }
  }
}

// Chave de serviço tem 2 espaços; o bloco vai até a próxima chave de nível
// serviço ou de nível topo (`volumes:`, `networks:`).
function blocoDoServico(cfg: string, svc: string): string {
  const inicio = cfg.search(new RegExp(`^  ${svc}:$`, 'm'));
  if (inicio < 0) return '';
  const resto = cfg.slice(inicio);
  const proxServico = resto.slice(1).search(/^ {2}\S/m);
  const corteServico = proxServico < 0 ? Infinity : proxServico + 1;
  const proxTopo = resto.slice(1).search(/\n(?=\S)/);
  const corteTopo = proxTopo < 0 ? Infinity : proxTopo + 1;
  return resto.slice(0, Math.min(corteServico, corteTopo));
}

// O Compose renderiza duração como `4m0s`, `1m30s`, `30s` — nunca `240s`.
// Um match por literal `240s` mediria outra coisa.
function segundos(duracao: string): number {
  const m = /^(\d+h)?(\d+m)?(\d+s)?$/.exec(duracao.trim());
  if (!m || !m[0]) throw new Error(`duracao nao reconhecida: '${duracao}'`);
  const [h, min, s] = [m[1], m[2], m[3]].map((p) => (p ? Number(p.slice(0, -1)) : 0));
  return (h ?? 0) * 3600 + (min ?? 0) * 60 + (s ?? 0);
}

describe('compose da homologação — regressão do incidente de 2026-12-09', () => {
  const cfg = composeConfig();

  // Dente da máscara: sem ele, uma regex quebrada só apareceria como segredo
  // no log do CI, e o `expect` que falha imprimiria o render inteiro.
  it('a máscara esconde o valor de ambiente do render', () => {
    expect(cfg).toContain('POSTGRES_USER:<oculto>');
    expect(cfg).not.toContain(VALOR_CANARIO);
    expect(mascaraSegredos('  POSTGRES_PASSWORD: senha-de-teste\n')).toBe(
      '  POSTGRES_PASSWORD:<oculto>\n',
    );
  });

  it('a api tem start_period para o boot real (migrate + prepara-papeis)', () => {
    const bloco = blocoDoServico(cfg, 'api');
    const m = /^\s+start_period:\s*(\S+)\s*$/m.exec(bloco);
    expect(m, 'bloco da api sem start_period').not.toBeNull();
    expect(segundos(m![1]!)).toBe(240);
  });

  it('o worker não herda o probe HTTP da imagem da api', () => {
    const bloco = blocoDoServico(cfg, 'worker');
    expect(bloco).toMatch(/healthcheck:\s*\n?\s*disable:\s*true/);
  });

  it('o web sobe depois da api saudável', () => {
    // A dependência é procurada dentro do `depends_on` inteiro: exigir `api`
    // como primeira chave deixaria o teste vermelho quando outra dependência
    // fosse declarada antes, sem mudança de comportamento.
    const bloco = blocoDoServico(cfg, 'web');
    const inicio = bloco.search(/^\s+depends_on:\s*$/m);
    expect(inicio, 'bloco do web sem depends_on').toBeGreaterThanOrEqual(0);
    const indentacao = /^ +/.exec(bloco.slice(inicio))?.[0].length ?? 0;
    const resto = bloco.slice(bloco.indexOf('\n', inicio) + 1);
    // O `depends_on` acaba na primeira linha com indentação ≤ à da chave.
    const fim = resto.search(new RegExp(`^ {0,${indentacao}}\\S`, 'm'));
    const depende = fim < 0 ? resto : resto.slice(0, fim);
    expect(depende).toMatch(/^\s+api:\s*\n\s+condition:\s*service_healthy$/m);
  });
});
