// tooling/scripts/garante-no-ar.spec.ts
//
// pt-BR: spec do `infra/vps/garante-no-ar.sh` — o timer que religa a stack de
// homologação quando o health cai (incidente de 2026-12-09: `web` ficou em
// `Created` e o nginx devolveu 502 por ~2 dias).
//
// O script é shell puro e não tem seam de injeção: o spec o executa de verdade,
// com `curl`, `docker`, `pgrep`, `flock` e `sleep` STUB num diretório temporário
// no `PATH` e as URLs/diretórios por variável de ambiente. Cada chamada de stub
// vira uma linha em `chamadas.txt` — a asserção é sobre o que o script FEZ, não
// sobre o texto dele.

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
const UNITS = join(new URL('../../infra/vps', import.meta.url).pathname);

let raiz: string;
let chamadas: string;
/** Relógio virtual (s): `sleep` e `curl` que estoura o `-m` avançam o tempo. */
let relogio: string;

/** Variáveis que mudam o comportamento dos stubs (o resto é fixo). */
interface Cenario {
  /** Substring do argv do `curl` que falha (vazio = tudo saudável). */
  curlFalha?: string;
  /** Quantas vezes o `curl` falha antes de passar (ausente = sempre). */
  curlFalhaVezes?: number;
  /** Atraso (s) que o health leva para responder: o `curl` estoura o próprio
   * `-m` quando o orçamento é menor que o atraso (exit 28), como numa VPS sem CPU. */
  curlLatencia?: number;
  /** Substring do argv do `curl` a que a latência se aplica (vazio = todas). */
  curlLatenciaSo?: string;
  /** O que `docker inspect` responde (vazio = container ausente). */
  estadoApi?: string;
  /** Quantas respostas `starting` o `docker inspect` dá antes do estado final. */
  startingAte?: number;
  /** Substring do argv do `docker` que sai com erro. */
  dockerFalha?: string;
  /** O `pgrep` casa (deploy em curso)? */
  pgrepCasa?: boolean;
  /** O `flock` falha (o deploy segura o lock)? */
  flockFalha?: boolean;
  /** O `timeout` do `up -d web` estoura (sai 124)? */
  timeoutEstoura?: boolean;
  /** Só o marcador é passado: os outros defaults do script valem. */
  semEnv?: boolean;
}

function stub(nome: string, corpo: string): void {
  const p = join(raiz, 'bin', nome);
  writeFileSync(p, `#!/bin/sh\n${corpo}\n`);
  chmodSync(p, 0o755);
}

// Devolve o código de saída: sem ele, "não fez nada" passaria igual a
// "quebrou antes de começar" (o script inexistente também não chama o docker).
function rodar(c: Cenario = {}): number {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${join(raiz, 'bin')}:${process.env.PATH}`,
    CHAMADAS: chamadas,
    RELOGIO: relogio,
    CONTADOR_CURL: join(raiz, 'contador-curl'),
    CONTADOR_INSPECT: join(raiz, 'contador-inspect'),
    CURL_FALHA: c.curlFalha ?? '',
    CURL_FALHA_VEZES: c.curlFalhaVezes === undefined ? '' : String(c.curlFalhaVezes),
    CURL_LATENCIA: c.curlLatencia === undefined ? '' : String(c.curlLatencia),
    CURL_LATENCIA_SO: c.curlLatenciaSo ?? '',
    DOCKER_ESTADO_API: c.estadoApi === undefined ? 'unhealthy' : c.estadoApi,
    DOCKER_STARTING_ATE: String(c.startingAte ?? 0),
    DOCKER_FALHA: c.dockerFalha ?? '',
    PGPREP_CASA: c.pgrepCasa ? '1' : '',
    FLOCK_FALHA: c.flockFalha ? '1' : '',
    TIMEOUT_ESTOURA: c.timeoutEstoura ? '1' : '',
    GARANTE_NO_AR_MARCADOR: join(raiz, 'marcador'),
  };
  if (!c.semEnv) {
    Object.assign(env, {
      GARANTE_NO_AR_DIR: join(raiz, 'app'),
      GARANTE_NO_AR_OVERRIDE: join(raiz, 'override.yml'),
      GARANTE_NO_AR_WEB_URL: 'http://127.0.0.1:8081/api/health',
      GARANTE_NO_AR_API_URL: 'http://127.0.0.1:8080/api/v1/health',
      GARANTE_NO_AR_CONTAINER_API: 'projeto-base-api',
      GARANTE_NO_AR_LOCK: join(raiz, 'lock'),
    });
  }
  // Cada execução começa em t=0: o que `piorCaso()` mede é uma execução só.
  writeFileSync(relogio, '0');
  const r = spawnSync('bash', [SCRIPT], { encoding: 'utf-8', env });
  return r.status ?? -1;
}

function linhas(prefixo: string): string[] {
  return readFileSync(chamadas, 'utf-8')
    .split('\n')
    .filter((l) => l.startsWith(`${prefixo} `));
}

const linhasDocker = (): string[] => linhas('docker');
const linhasCurl = (): string[] => linhas('curl');

/** Parede que a última execução gastou: o relógio virtual mais o `timeout` do
 * compose, que o stub não consome. `docker inspect` e `compose` sem `timeout`
 * ficam de fora — limite declarado no unit. */
function piorCaso(): number {
  const timeouts = linhas('timeout').map((l) => Number(l.split(' ')[1]));
  return Number(readFileSync(relogio, 'utf-8')) + timeouts.reduce((s, n) => s + n, 0);
}

/** Todo `curl` tem `-m`: sem ele o `curl` real espera para sempre e o unit morre
 * em `TimeoutStartSec` sem religar nada (o stub só registra o argv). */
function todoCurlTemOrcamento(): void {
  expect(linhasCurl().map((l) => l.match(/-m (\d+)/)?.[1])).not.toContain(undefined);
}

function marcador(servico: 'web' | 'api'): string {
  return join(raiz, `marcador.${servico}`);
}

/** A ordem dos comandos `docker compose` — é ela que o incidente mediu. */
function comandosCompose(): string[] {
  // O prefixo é fixo: `docker compose --env-file .env.production -f
  // docker-compose.yml -f <override>`. Sem o env e o override da VPS, o compose
  // sobe a stack sem `/etc/projeto-base/docker-compose.vps.yml`.
  return linhasDocker()
    .filter((l) => l.includes('compose'))
    .map((l) =>
      l.replace(/^docker compose --env-file \.env\.production -f docker-compose\.yml -f \S+ /, ''),
    );
}

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'garante-no-ar-'));
  chamadas = join(raiz, 'chamadas.txt');
  relogio = join(raiz, 'relogio');
  writeFileSync(relogio, '0');
  mkdirSync(join(raiz, 'bin'));
  mkdirSync(join(raiz, 'app'));
  writeFileSync(join(raiz, 'app', 'docker-compose.yml'), 'services: {}\n');
  writeFileSync(join(raiz, 'app', '.env.production'), '');
  writeFileSync(join(raiz, 'override.yml'), 'services: {}\n');
  writeFileSync(chamadas, '');
  // `sleep` stub mantém a espera instantânea (sem ele o spec duraria minutos) e
  // avança o relógio virtual: é ele que faz o laço com teto de parede terminar.
  stub(
    'sleep',
    [
      'echo "sleep $*" >> "$CHAMADAS"',
      'echo $(( $(cat "$RELOGIO") + $1 )) > "$RELOGIO"',
      'exit 0',
    ].join('\n'),
  );
  stub('date', 'cat "$RELOGIO"');
  // `timeout` stub repassa ao comando; `TIMEOUT_ESTOURA` simula o estouro (124).
  stub(
    'timeout',
    [
      'echo "timeout $*" >> "$CHAMADAS"',
      '[ -n "$TIMEOUT_ESTOURA" ] && exit 124',
      'shift',
      'exec "$@"',
    ].join('\n'),
  );
  // `CURL_FALHA` vazio = tudo saudável. O `case` com string vazia casaria
  // QUALQUER argv (`*""*`) e o caso "saudável" seria um teste de falha disfarçado.
  // `CURL_FALHA_VEZES` vazio = falha sempre; N = falha as N primeiras.
  stub(
    'curl',
    [
      'echo "curl $*" >> "$CHAMADAS"',
      'if [ -n "$CURL_FALHA" ]; then case "$*" in *"$CURL_FALHA"*)',
      '  n=$(cat "$CONTADOR_CURL" 2>/dev/null || echo 0)',
      '  echo $((n + 1)) > "$CONTADOR_CURL"',
      '  if [ -z "$CURL_FALHA_VEZES" ] || [ "$n" -lt "$CURL_FALHA_VEZES" ]; then exit 7; fi',
      ';; esac; fi',
      // Resposta lenta: o `curl` real sai 28 quando o `-m` é menor que o
      // atraso. Sem `-m` não há orçamento e a resposta lenta passa.
      'if [ -n "$CURL_LATENCIA" ]; then',
      '  case "$*" in *"$CURL_LATENCIA_SO"*) ;; *) exit 0 ;; esac',
      '  m=""; ant=""; for a in "$@"; do [ "$ant" = "-m" ] && m="$a"; ant="$a"; done',
      '  if [ -n "$m" ] && [ "$m" -lt "$CURL_LATENCIA" ]; then',
      '    echo $(( $(cat "$RELOGIO") + m )) > "$RELOGIO"',
      '    exit 28',
      '  fi',
      'fi',
      'exit 0',
    ].join('\n'),
  );
  stub(
    'docker',
    [
      'echo "docker $*" >> "$CHAMADAS"',
      'if [ "$1" = inspect ]; then',
      '  n=$(cat "$CONTADOR_INSPECT" 2>/dev/null || echo 0)',
      '  echo $((n + 1)) > "$CONTADOR_INSPECT"',
      '  if [ "$n" -lt "$DOCKER_STARTING_ATE" ]; then echo starting; exit 0; fi',
      '  if [ -n "$DOCKER_ESTADO_API" ]; then echo "$DOCKER_ESTADO_API"; fi',
      '  exit 0',
      'fi',
      'if [ -n "$DOCKER_FALHA" ]; then case "$*" in *"$DOCKER_FALHA"*) exit 1;; esac; fi',
      'exit 0',
    ].join('\n'),
  );
  stub('pgrep', 'echo "pgrep $*" >> "$CHAMADAS"\n[ -n "$PGPREP_CASA" ] && exit 0\nexit 1');
  stub('flock', 'echo "flock $*" >> "$CHAMADAS"\n[ -n "$FLOCK_FALHA" ] && exit 1\nexit 0');
});

afterEach(() => {
  rmSync(raiz, { recursive: true, force: true });
});

describe('garante-no-ar.sh', () => {
  it('com web e api saudáveis, não toca no docker', () => {
    expect(rodar()).toBe(0);
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(marcador('web'))).toBe(false);
    expect(existsSync(marcador('api'))).toBe(false);
  });

  it('com a api lenta (12 s, VPS sem CPU), não marca nem reinicia', () => {
    // MEDIDO 2026-12-15: 95 %st, `/api/v1/health` em 11,9 s. Com o probe de 2 s
    // a api saudável era lida como fora e a 2ª falha a reiniciava.
    expect(rodar({ curlLatencia: 12 })).toBe(0);
    expect(rodar({ curlLatencia: 12 })).toBe(0);
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(marcador('api'))).toBe(false);
    expect(existsSync(marcador('web'))).toBe(false);
  });

  it('o pior caso de cada caminho de remediação cabe no `TimeoutStartSec` do unit', () => {
    // O spec simula a parede: cada `curl` que estoura gasta o `-m` inteiro e cada
    // `sleep` gasta o seu. O teto é o do unit; o `= ~N s` do comentário dele é o
    // teto aritmético e não pode ficar abaixo do que o script executa.
    const service = readFileSync(join(UNITS, 'garante-no-ar.service'), 'utf-8');
    const declarado = Number(service.match(/= ~(\d+) s/)?.[1]);
    const teto = Number(service.match(/TimeoutStartSec=(\d+)/)?.[1]);
    expect(declarado).toBeGreaterThan(0);
    expect(teto).toBeGreaterThan(0);
    // Tudo estoura: a api fica em `starting` para sempre (60 × 5 s) e o web não
    // volta nem depois do restart.
    rodar({ curlLatencia: 9999, startingAte: 999 });
    expect(rodar({ curlLatencia: 9999, startingAte: 999 })).toBe(1);
    todoCurlTemOrcamento();
    expect(piorCaso()).toBeLessThanOrEqual(declarado);
    writeFileSync(chamadas, '');
    // Web no ar, api em boot para sempre e sem responder: o `saude` final da api
    // roda e gasta o orçamento dele.
    rodar({ curlLatencia: 9999, curlLatenciaSo: '8080', startingAte: 999 });
    expect(rodar({ curlLatencia: 9999, curlLatenciaSo: '8080', startingAte: 999 })).toBe(1);
    todoCurlTemOrcamento();
    expect(piorCaso()).toBeLessThanOrEqual(declarado);
    writeFileSync(chamadas, '');
    // Web que só volta na última tentativa da espera final (91 falhas: 2 probes +
    // 30 + 59), api em boot para sempre e sem responder: o `&&` não curto-circuita
    // e o `saude` final da api gasta o orçamento dele depois do caminho longo.
    const c = {
      curlFalha: '8081',
      curlFalhaVezes: 91,
      curlLatencia: 9999,
      curlLatenciaSo: '8080',
      startingAte: 999,
    };
    rodar(c);
    expect(rodar(c)).toBe(1);
    todoCurlTemOrcamento();
    expect(piorCaso()).toBeLessThanOrEqual(declarado);
    expect(declarado).toBeLessThanOrEqual(teto);
  });

  it('a api lenta que voltou conta como stack religada', () => {
    // 2 falhas (1 por execução) e depois a api responde em 12 s: o critério
    // final de sucesso usa o mesmo orçamento de 30 s do probe que decide agir.
    // Com `-m 2` a api saudável era reportada como "stack NAO voltou".
    const c = { curlFalha: '8080', curlFalhaVezes: 2, curlLatencia: 12, curlLatenciaSo: '8080' };
    rodar(c);
    expect(rodar(c)).toBe(0);
    expect(comandosCompose()).toEqual(['restart api', 'up -d --no-deps web']);
    // 2 probes + 1 tentativa da espera + o `saude` final. Com `-m 2` na espera a
    // api saudável de 12 s falharia as 75 tentativas (≈300 s) e o journal diria
    // "api NAO voltou" antes do veredito certo.
    expect(linhasCurl().filter((l) => l.includes('8080'))).toHaveLength(4);
    expect(existsSync(marcador('api'))).toBe(false);
  });

  it('a espera pós-remediação cobre o boot medido da api (~155 s)', () => {
    // No boot (migrate + prepara-papeis) a conexão é recusada: cada tentativa
    // falha na hora e custa só o `sleep`. A api volta na 80ª chamada (2 probes +
    // 78 tentativas ≈ 156 s); com 9 tentativas a espera desistiria em ~18 s.
    rodar({ curlFalha: '8080', curlFalhaVezes: 80 });
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 80 })).toBe(0);
    expect(comandosCompose()).toEqual(['restart api', 'up -d --no-deps web']);
    expect(existsSync(marcador('api'))).toBe(false);
  });

  it('na primeira falha, só marca — não age', () => {
    expect(rodar({ curlFalha: '8080' })).toBe(0);
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(marcador('api'))).toBe(true);
    expect(existsSync(marcador('web'))).toBe(false);
  });

  it('na segunda falha da api, reinicia a api, espera ela voltar e sobe o web', () => {
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 3 })).toBe(0);
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 3 })).toBe(0);
    // O `restart api` vem ANTES do `up -d web`: o `up` com dependência espera
    // a api saudável, e a api só fica saudável depois do restart.
    expect(comandosCompose()).toEqual(['restart api', 'up -d --no-deps web']);
    // Toda chamada ao compose leva o env e o override da VPS: sem eles o
    // compose sobe a stack sem `/etc/projeto-base/docker-compose.vps.yml`.
    for (const l of linhasDocker().filter((l) => l.includes('compose'))) {
      expect(l).toContain('--env-file .env.production');
      expect(l).toContain(`-f ${join(raiz, 'override.yml')}`);
    }
    // A api falhou as 2 primeiras vezes (1 por execução) e só voltou na 3ª:
    // sem o `espera` depois do restart, o `saude` final seria a 2ª chamada
    // (ainda falhando) e o script sairia 1 com a api no boot.
    const depoisDoRestart = linhasCurl().slice(
      linhasCurl().findIndex((l) => l.includes('8080')) + 1,
    );
    expect(depoisDoRestart.filter((l) => l.includes('8080')).length).toBeGreaterThanOrEqual(2);
    expect(existsSync(marcador('api'))).toBe(false);
  });

  it('com o web fora e a api no ar, sobe o web sem reiniciar a api', () => {
    // O web falha 1 vez por execução (o health inicial) e volta depois do `up`.
    expect(rodar({ curlFalha: '8081', curlFalhaVezes: 2 })).toBe(0);
    expect(rodar({ curlFalha: '8081', curlFalhaVezes: 2 })).toBe(0);
    expect(comandosCompose()).toEqual(['up -d --no-deps web']);
    // `--remove-orphans` apagaria container descartável do operador.
    expect(linhasDocker().join('\n')).not.toContain('--remove-orphans');
    // O `up -d web` tem teto próprio: sem ele, um pull de imagem ou um daemon
    // lento estouraria o `TimeoutStartSec` do unit no meio da remediação.
    expect(linhas('timeout')).toEqual([
      `timeout 180 docker compose --env-file .env.production -f docker-compose.yml -f ${join(raiz, 'override.yml')} up -d --no-deps web`,
    ]);
    expect(existsSync(marcador('web'))).toBe(false);
  });

  it('com a api em boot (`starting`), espera o health do Docker e não reinicia', () => {
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 5 })).toBe(0);
    expect(
      rodar({ curlFalha: '8080', curlFalhaVezes: 5, startingAte: 3, estadoApi: 'healthy' }),
    ).toBe(0);
    expect(comandosCompose()).toEqual(['up -d --no-deps web']);
    // 3 respostas `starting` no laço + a 4ª (já `healthy`, que quebra o laço) +
    // a reavaliação antes de decidir.
    const inspecoes = linhasDocker().filter((l) => l.startsWith('docker inspect'));
    expect(inspecoes).toHaveLength(5);
    expect(inspecoes[0]).toContain('projeto-base-api');
    expect(existsSync(marcador('api'))).toBe(false);
  });

  it('quando o boot falha (o health vira `unhealthy`), reinicia a api', () => {
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 5 })).toBe(0);
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 5, startingAte: 2 })).toBe(0);
    expect(comandosCompose()).toEqual(['restart api', 'up -d --no-deps web']);
    expect(existsSync(marcador('api'))).toBe(false);
  });

  it('com a api em crash-loop (`starting` para sempre), o laço tem teto e não reinicia', () => {
    // Cada restart do `restart: unless-stopped` devolve o health para
    // `starting`: sem teto, o laço só terminaria quando o systemd matasse o
    // unit em `TimeoutStartSec`.
    rodar({ curlFalha: '8080' });
    expect(rodar({ curlFalha: '8080', startingAte: 999 })).toBe(1);
    expect(comandosCompose()).toEqual(['up -d --no-deps web']);
    expect(linhas('sleep').filter((l) => l === 'sleep 5')).toHaveLength(60);
    expect(existsSync(marcador('api'))).toBe(true);
  });

  it('se o `up -d web` estoura o tempo, sai com erro sem reiniciar o web', () => {
    rodar({ curlFalha: '8081' });
    expect(rodar({ curlFalha: '8081', timeoutEstoura: true })).toBe(1);
    expect(comandosCompose()).toEqual([]);
    expect(existsSync(marcador('web'))).toBe(true);
  });

  it('sem o container da api, sobe a api em vez de reiniciar', () => {
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 4 })).toBe(0);
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 4, estadoApi: '' })).toBe(0);
    expect(comandosCompose()).toEqual(['up -d api', 'up -d --no-deps web']);
  });

  it('com deploy em curso (pgrep), não age mesmo na segunda falha', () => {
    expect(rodar({ curlFalha: '8080', pgrepCasa: true })).toBe(0);
    expect(rodar({ curlFalha: '8080', pgrepCasa: true })).toBe(0);
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(marcador('api'))).toBe(false);
    expect(readFileSync(chamadas, 'utf-8')).toContain(
      'pgrep -f /deploy-projeto-base [0-9a-f]{40}$',
    );
  });

  it('com o deploy segurando o lock, não age mesmo na segunda falha', () => {
    expect(rodar({ curlFalha: '8080', flockFalha: true })).toBe(0);
    expect(rodar({ curlFalha: '8080', flockFalha: true })).toBe(0);
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(marcador('api'))).toBe(false);
    expect(readFileSync(chamadas, 'utf-8')).toContain('flock -n 9');
  });

  it('se o web não volta depois do restart, sai com erro e mantém o marcador', () => {
    rodar({ curlFalha: '8081' });
    expect(rodar({ curlFalha: '8081' })).toBe(1);
    expect(comandosCompose()).toEqual(['up -d --no-deps web', 'restart web']);
    expect(existsSync(marcador('web'))).toBe(true);
  });

  it('com o web no ar e a api sem voltar, sai com erro e mantém o marcador', () => {
    // O `/api/health` do web responde 200 sem consultar a api: sem o probe da
    // api no caminho de sucesso, o log diria "stack religada" com a api fora.
    rodar({ curlFalha: '8080' });
    expect(rodar({ curlFalha: '8080' })).toBe(1);
    expect(comandosCompose()).toEqual(['restart api', 'up -d --no-deps web']);
    expect(existsSync(marcador('api'))).toBe(true);
  });

  it('se o compose falha, sai com erro sem seguir para o próximo passo', () => {
    rodar({ curlFalha: '8080' });
    expect(rodar({ curlFalha: '8080', dockerFalha: 'restart api' })).toBe(1);
    expect(comandosCompose()).toEqual(['restart api']);
    expect(existsSync(marcador('api'))).toBe(true);
  });

  it('uma falha do web seguida de uma da api não age: os marcadores são por serviço', () => {
    expect(rodar({ curlFalha: '8081' })).toBe(0);
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 4 })).toBe(0);
    expect(linhasDocker()).toEqual([]);
    expect(existsSync(marcador('web'))).toBe(true);
    expect(existsSync(marcador('api'))).toBe(true);
    expect(rodar({ curlFalha: '8080', curlFalhaVezes: 4 })).toBe(0);
    expect(comandosCompose()).toEqual(['restart api', 'up -d --no-deps web']);
  });

  it('depois de um health bom, os marcadores somem e a falha seguinte é a primeira de novo', () => {
    rodar({ curlFalha: '8080' });
    expect(existsSync(marcador('api'))).toBe(true);
    expect(rodar()).toBe(0);
    expect(existsSync(marcador('api'))).toBe(false);
    expect(rodar({ curlFalha: '8080' })).toBe(0);
    expect(linhasDocker()).toEqual([]);
  });

  it('sem nenhuma variável de ambiente, os defaults do script valem', () => {
    // O unit de produção (`ExecStart=/usr/local/bin/garante-no-ar-projeto-base`)
    // roda sem env nenhum; o marcador é o único efeito colateral do caminho saudável.
    expect(rodar({ semEnv: true })).toBe(0);
    expect(linhasCurl().map((l) => l.split(' ').pop())).toEqual([
      'http://127.0.0.1:8081/api/health',
      'http://127.0.0.1:8080/api/v1/health',
    ]);
  });
});

describe('units systemd', () => {
  const service = readFileSync(join(UNITS, 'garante-no-ar.service'), 'utf-8');
  const timer = readFileSync(join(UNITS, 'garante-no-ar.timer'), 'utf-8');

  it('o service aponta para o script instalado e dá tempo para o pior caso', () => {
    expect(service).toContain('ExecStart=/usr/local/bin/garante-no-ar-projeto-base');
    expect(service).toContain('TimeoutStartSec=1200');
    expect(service).toContain('Type=oneshot');
  });

  it('o service tem o endurecimento que o runbook instala', () => {
    expect(service).toContain('NoNewPrivileges=yes');
    expect(service).toContain('PrivateTmp=yes');
    expect(service).toContain('ProtectHome=yes');
    expect(service).toContain('ProtectSystem=full');
  });

  it('o timer usa OnCalendar com Persistent — OnUnitActiveSec não rearma com o unit em failed', () => {
    expect(timer).toContain('OnCalendar=*-*-* *:*:00');
    expect(timer).toContain('Persistent=true');
    expect(timer).not.toMatch(/^\s*OnUnitActiveSec=/m);
  });
});
