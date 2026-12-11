// tooling/scripts/garante-no-ar.spec.ts
//
// pt-BR: spec do `infra/vps/garante-no-ar.sh` — o timer que religa a stack de
// homologação quando o health cai (incidente de 2026-12-09: `web` ficou em
// `Created` e o nginx devolveu 502 por ~2 dias).
//
// O script é shell puro e não tem seam de injeção: o spec o executa de verdade,
// com `curl`, `docker` e `sleep` STUB num diretório temporário no `PATH` e as
// URLs/diretórios por variável de ambiente. Cada chamada de stub vira uma linha
// em `chamadas.txt` — a asserção é sobre o que o script FEZ, não sobre o texto
// dele.

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = new URL('../../infra/vps/garante-no-ar.sh', import.meta.url).pathname;

let raiz: string;
let chamadas: string;

function stub(nome: string, corpo: string): void {
  const p = join(raiz, 'bin', nome);
  writeFileSync(p, `#!/bin/sh\n${corpo}\n`);
  chmodSync(p, 0o755);
}

// Devolve o código de saída: sem ele, "não fez nada" passaria igual a
// "quebrou antes de começar" (o script inexistente também não chama o docker).
function rodar(falha: string): number {
  const r = spawnSync('bash', [SCRIPT], {
    encoding: 'utf-8',
    env: {
      ...process.env,
      PATH: `${join(raiz, 'bin')}:${process.env.PATH}`,
      CURL_FALHA: falha,
      CHAMADAS: chamadas,
      GARANTE_NO_AR_DIR: join(raiz, 'app'),
      GARANTE_NO_AR_OVERRIDE: join(raiz, 'override.yml'),
      GARANTE_NO_AR_WEB_URL: 'http://127.0.0.1:8081/api/health',
      GARANTE_NO_AR_API_URL: 'http://127.0.0.1:8080/api/v1/health',
      GARANTE_NO_AR_MARCADOR: join(raiz, 'marcador'),
    },
  });
  return r.status ?? -1;
}

function linhasDocker(): string[] {
  return readFileSync(chamadas, 'utf-8')
    .split('\n')
    .filter((l) => l.startsWith('docker '));
}

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'garante-no-ar-'));
  chamadas = join(raiz, 'chamadas.txt');
  mkdirSync(join(raiz, 'bin'));
  mkdirSync(join(raiz, 'app'));
  writeFileSync(join(raiz, 'app', 'docker-compose.yml'), 'services: {}\n');
  writeFileSync(join(raiz, 'app', '.env.production'), '');
  writeFileSync(chamadas, '');
  // `sleep` stub mantém a espera instantânea; sem ele o spec duraria minutos.
  stub('sleep', 'exit 0');
  // `CURL_FALHA` vazio = tudo saudável. O `case` com string vazia casaria
  // QUALQUER argv (`*""*`) e o caso "saudável" seria um teste de falha disfarçado.
  stub(
    'curl',
    [
      'echo "curl $*" >> "$CHAMADAS"',
      'if [ -n "$CURL_FALHA" ]; then case "$*" in *"$CURL_FALHA"*) exit 7;; esac; fi',
      'exit 0',
    ].join('\n'),
  );
  stub('docker', 'echo "docker $*" >> "$CHAMADAS"\nexit 0');
});

afterEach(() => {
  rmSync(raiz, { recursive: true, force: true });
});

describe('garante-no-ar.sh', () => {
  it('com web e api saudáveis, não toca no docker', () => {
    expect(rodar('')).toBe(0);
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(join(raiz, 'marcador'))).toBe(false);
  });

  it('na primeira falha, só marca — não age', () => {
    rodar('8080');
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(join(raiz, 'marcador'))).toBe(true);
  });

  it('na segunda falha consecutiva com a api fora, reinicia a api e sobe o web', () => {
    expect(rodar('8080')).toBe(0);
    expect(rodar('8080')).toBe(0);
    const docker = linhasDocker();
    expect(docker.some((l) => l.includes('compose') && l.endsWith('restart api'))).toBe(true);
    expect(docker.some((l) => l.includes('compose') && l.endsWith('up -d web'))).toBe(true);
    expect(existsSync(join(raiz, 'marcador'))).toBe(false);
  });

  it('com o web fora e a api no ar, sobe o web sem reiniciar a api', () => {
    rodar('8081');
    rodar('8081');
    const docker = linhasDocker();
    expect(docker.some((l) => l.endsWith('up -d web'))).toBe(true);
    expect(docker.some((l) => l.endsWith('restart api'))).toBe(false);
    expect(docker.join('\n')).not.toContain('--remove-orphans');
    expect(docker.join('\n')).not.toContain('--wait');
  });

  it('com deploy em curso, não age mesmo na segunda falha', () => {
    stub('pgrep', 'echo "pgrep $*" >> "$CHAMADAS"\nexit 0');
    rodar('8080');
    rodar('8080');
    expect(linhasDocker()).toEqual([]);
    expect(readFileSync(chamadas, 'utf-8')).toContain(
      'pgrep -f /deploy-projeto-base [0-9a-f]{40}$',
    );
  });

  it('se o web não volta depois do restart, sai com erro e mantém o marcador', () => {
    rodar('8081');
    expect(rodar('8081')).toBe(1);
    expect(linhasDocker().some((l) => l.endsWith('restart web'))).toBe(true);
    expect(existsSync(join(raiz, 'marcador'))).toBe(true);
  });

  it('depois de um health bom, o marcador some e a falha seguinte é a primeira de novo', () => {
    rodar('8080');
    expect(existsSync(join(raiz, 'marcador'))).toBe(true);
    rodar('');
    expect(existsSync(join(raiz, 'marcador'))).toBe(false);
    rodar('8080');
    expect(linhasDocker()).toEqual([]);
  });
});
