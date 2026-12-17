import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CheckResult } from './check-types';

export const MIRROR = 'mirror.gcr.io';
const PASTA = '.github/workflows';

const INICIO_DE_JOBS = /^jobs:\s*$/;
const FIM_DE_JOBS = /^[A-Za-z0-9_-]+:/;
const INICIO_DE_JOB = /^ {2}([A-Za-z0-9_-]+):\s*$/;
const INICIO_DE_PASSO = /^ {6}- /;
const USA_BUILDX = /uses:\s*docker\/setup-buildx-action@/;
// `ci:local` também roda `test:integration test:e2e` (package.json), então um
// job que o use sobe Testcontainers do mesmo jeito.
const RODA_TESTCONTAINERS = /\b(test:integration|test:e2e|ci:local)\b/;
const DRIVER_OPTS = /driver-opts:.*image=mirror\.gcr\.io\//;
// O mirror tem de ser o PRIMEIRO da lista: o buildkit tenta na ordem, e com o
// Hub na frente o `toomanyrequests` volta antes de o mirror ser consultado.
const MIRROR_DO_BUILDKITD = /mirrors\s*=\s*\[\s*["']mirror\.gcr\.io["']/;
const SECAO_DOCKER_IO = /\[registry\."docker\.io"\]/;
const CHAVE_DE_ENV = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$/;
const RYUK = /^mirror\.gcr\.io\/testcontainers\/ryuk:\S+$/;
const COMENTARIO = /^\s*#/;
const viva = (linha: string): boolean => !COMENTARIO.test(linha);
// shortcut: o gate lê a forma canônica do YAML (`env:` em bloco, `driver-opts:`
// e `mirrors` numa linha, chave sem aspas); `env: {A: b}`, valor em bloco e
// lista multilinha são acusado sem medir — troque por um parser YAML se o
// ci.yml sair dessa forma.

interface Bloco {
  inicio: number; // 1-based, para a mensagem de erro
  linhas: string[];
}

function blocos(linhas: string[], inicioDe: RegExp, dentroDe: (linha: string) => boolean): Bloco[] {
  const encontrados: Bloco[] = [];
  let atual: Bloco | undefined;
  for (const [i, linha] of linhas.entries()) {
    if (!dentroDe(linha)) continue;
    if (inicioDe.test(linha)) {
      atual = { inicio: i + 1, linhas: [linha] };
      encontrados.push(atual);
    } else if (atual) {
      atual.linhas.push(linha);
    }
  }
  return encontrados;
}

function semAspas(valor: string): string {
  return valor
    .replace(/\s+#.*$/, '')
    .trim()
    .replace(/^["']|["']$/g, '');
}

/** As chaves de um bloco `env:` de indentação `base` (0 = workflow, 4 = job). */
function envDoBloco(linhas: string[], base: number): Record<string, string> {
  const env: Record<string, string> = {};
  let dentro = false;
  for (const linha of linhas) {
    if (!viva(linha) || linha.trim() === '') continue;
    const indent = linha.length - linha.trimStart().length;
    if (indent === base && /^env:\s*$/.test(linha.trim())) {
      dentro = true;
      continue;
    }
    if (!dentro) continue;
    if (indent <= base) {
      dentro = false;
      continue;
    }
    const chave = indent === base + 2 ? CHAVE_DE_ENV.exec(linha.trim()) : null;
    if (chave?.[1]) env[chave[1]] = semAspas(chave[2] ?? '');
  }
  return env;
}

function confereWorkflow(
  arquivo: string,
  conteudo: string,
  errors: string[],
): { buildx: number; testes: number } {
  const linhas = conteudo.split('\n');
  let dentroDeJobs = false;
  const noEscopoDeJobs = (linha: string): boolean => {
    if (INICIO_DE_JOBS.test(linha)) dentroDeJobs = true;
    else if (FIM_DE_JOBS.test(linha)) dentroDeJobs = false;
    return dentroDeJobs;
  };
  let buildx = 0;
  let testes = 0;

  for (const job of blocos(linhas, INICIO_DE_JOB, noEscopoDeJobs)) {
    const nome = INICIO_DE_JOB.exec(job.linhas[0] ?? '')?.[1] ?? '?';
    const passos = blocos(job.linhas, INICIO_DE_PASSO, () => true);

    for (const passo of passos) {
      if (!passo.linhas.some((l) => viva(l) && USA_BUILDX.test(l))) continue;
      buildx++;
      const onde = `${arquivo}:${job.inicio + passo.inicio - 1}`;
      if (!passo.linhas.some((l) => viva(l) && DRIVER_OPTS.test(l))) {
        errors.push(
          `${onde}: o passo docker/setup-buildx-action não puxa o buildkit pelo mirror — acrescente 'driver-opts: image=${MIRROR}/moby/buildkit:buildx-stable-1'`,
        );
      }
      if (
        !passo.linhas.some((l) => viva(l) && SECAO_DOCKER_IO.test(l)) ||
        !passo.linhas.some((l) => viva(l) && MIRROR_DO_BUILDKITD.test(l))
      ) {
        errors.push(
          `${onde}: o passo docker/setup-buildx-action não espelha o docker.io no buildkitd — acrescente 'buildkitd-config-inline' com [registry."docker.io"] mirrors = ["${MIRROR}"]`,
        );
      }
    }

    const passosDeTeste = passos.filter((p) =>
      p.linhas.some((l) => viva(l) && RODA_TESTCONTAINERS.test(l)),
    );
    if (passosDeTeste.length === 0) continue;
    testes++;
    const onde = `${arquivo}:${job.inicio}: o job '${nome}' roda teste com Testcontainers`;
    // O `env:` do passo que roda o teste sobrepõe o do job; o de qualquer
    // outro passo não alcança o teste.
    const envDoJob = { ...envDoBloco(linhas, 0), ...envDoBloco(job.linhas, 4) };
    for (const passo of passosDeTeste) {
      const env = { ...envDoJob, ...envDoBloco(passo.linhas, 8) };
      const prefixo = env['TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX'];
      if (prefixo === undefined) {
        errors.push(
          `${onde} e não declara TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: ${MIRROR}/library/`,
        );
      } else if (prefixo !== `${MIRROR}/library/`) {
        errors.push(
          `${onde} com TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX '${prefixo}' — tem de ser '${MIRROR}/library/': sem o 'library/' a imagem oficial não existe nesse caminho do mirror`,
        );
      }
      const ryuk = env['RYUK_CONTAINER_IMAGE'];
      if (ryuk === undefined) {
        errors.push(
          `${onde} e não declara RYUK_CONTAINER_IMAGE: ${MIRROR}/testcontainers/ryuk:<tag>`,
        );
      } else if (!RYUK.test(ryuk)) {
        errors.push(
          `${onde} com RYUK_CONTAINER_IMAGE '${ryuk}' — tem de ser '${MIRROR}/testcontainers/ryuk:<tag>'`,
        );
      }
    }
  }

  return { buildx, testes };
}

export function checkCiRegistryMirror(opts: { repoRoot: string }): CheckResult {
  const errors: string[] = [];
  const pasta = join(opts.repoRoot, PASTA);
  if (!existsSync(pasta)) {
    return { ok: false, errors: [`${PASTA} não existe — o gate não tem o que medir`] };
  }

  let buildx = 0;
  let testes = 0;
  for (const arquivo of readdirSync(pasta)
    .filter((n) => /\.ya?ml$/.test(n))
    .sort()) {
    const contagem = confereWorkflow(arquivo, readFileSync(join(pasta, arquivo), 'utf-8'), errors);
    buildx += contagem.buildx;
    testes += contagem.testes;
  }
  if (buildx === 0) {
    errors.push(`${PASTA}: nenhum passo docker/setup-buildx-action encontrado — gate inerte`);
  }
  if (testes === 0) {
    errors.push(`${PASTA}: nenhum job com test:integration ou test:e2e encontrado — gate inerte`);
  }

  return { ok: errors.length === 0, errors };
}
