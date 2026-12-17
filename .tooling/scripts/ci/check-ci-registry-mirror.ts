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
const RODA_TESTCONTAINERS = /\btest:(integration|e2e)\b/;
const DRIVER_OPTS = /driver-opts:.*image=mirror\.gcr\.io\//;
const MIRROR_DO_BUILDKITD = /mirrors\s*=\s*\[\s*["']mirror\.gcr\.io["']\s*\]/;
const PREFIXO = /^\s+TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX:\s*(.*?)\s*$/;
const RYUK = /^\s+RYUK_CONTAINER_IMAGE:\s*(.*?)\s*$/;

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
  return valor.replace(/^["']|["']$/g, '');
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
      if (!passo.linhas.some((l) => USA_BUILDX.test(l))) continue;
      buildx++;
      const onde = `${arquivo}:${job.inicio + passo.inicio - 1}`;
      if (!passo.linhas.some((l) => DRIVER_OPTS.test(l))) {
        errors.push(
          `${onde}: o passo docker/setup-buildx-action não puxa o buildkit pelo mirror — acrescente 'driver-opts: image=${MIRROR}/moby/buildkit:buildx-stable-1'`,
        );
      }
      if (!passo.linhas.some((l) => MIRROR_DO_BUILDKITD.test(l))) {
        errors.push(
          `${onde}: o passo docker/setup-buildx-action não espelha o docker.io no buildkitd — acrescente 'buildkitd-config-inline' com [registry."docker.io"] mirrors = ["${MIRROR}"]`,
        );
      }
    }

    if (!job.linhas.some((l) => RODA_TESTCONTAINERS.test(l))) continue;
    testes++;
    const onde = `${arquivo}:${job.inicio}: o job '${nome}' roda teste com Testcontainers`;
    const prefixo = job.linhas.map((l) => PREFIXO.exec(l)?.[1]).find((v) => v !== undefined);
    if (prefixo === undefined) {
      errors.push(`${onde} e não declara TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX: ${MIRROR}/library/`);
    } else if (semAspas(prefixo) !== `${MIRROR}/library/`) {
      errors.push(
        `${onde} com TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX '${semAspas(prefixo)}' — tem de ser '${MIRROR}/library/': sem o 'library/' a imagem oficial não existe nesse caminho do mirror`,
      );
    }
    const ryuk = job.linhas.map((l) => RYUK.exec(l)?.[1]).find((v) => v !== undefined);
    if (ryuk === undefined) {
      errors.push(
        `${onde} e não declara RYUK_CONTAINER_IMAGE: ${MIRROR}/testcontainers/ryuk:<tag>`,
      );
    } else if (!semAspas(ryuk).startsWith(`${MIRROR}/testcontainers/ryuk:`)) {
      errors.push(
        `${onde} com RYUK_CONTAINER_IMAGE '${semAspas(ryuk)}' — tem de começar com '${MIRROR}/testcontainers/ryuk:'`,
      );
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
