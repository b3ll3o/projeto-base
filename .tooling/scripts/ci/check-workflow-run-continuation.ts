/**
 * SEM shebang, de propósito — ver `preflight-gates.ts` para a justificativa
 * (este módulo é importado, não executado).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CheckResult } from './check-types';

/**
 * Fecha a classe "comentário dentro de uma continuação por `\`" nos blocos
 * `run:` dos workflows.
 *
 * ## O defeito (medido em 2026-12-12, PR #221)
 *
 * `deploy.yml` tinha cinco linhas de comentário no meio do `ssh … \`. O shell
 * remove `\`+newline ANTES de tokenizar, então `-o ConnectTimeout=10` e
 * `# MEDIDO …` viram uma linha lógica só: o `#` inicia comentário e encerra o
 * comando. Medido com `ssh() { echo "SSH ARGS: [$*]"; }` no mesmo trecho:
 * `SSH ARGS: [-o ConnectTimeout=10]`, `bash: linha 4: -o: comando não
 * encontrado`, `exit=127` — o `ssh` rodava sem destino. `bash -n` devolve
 * `rc=0`: é sintaticamente válido.
 *
 * ## A regra
 *
 * Dentro de um bloco `run: |` (ou `>`), uma linha cujo conteúdo começa com `#`
 * logo depois de uma linha que termina em `\` é ERRO: o comentário engole o
 * resto do comando. Comentário é sempre bem-vindo — antes do comando.
 *
 * ## O que este gate NÃO pega
 *
 * - **`run:` de linha única** (`run: echo x`): não há bloco para varrer.
 * - **Heredoc**: um `#` depois de uma linha com `\` DENTRO de um heredoc é
 *   conteúdo, não comentário — e o gate acusa (falso positivo possível).
 * - **O resto do shell**: quoting, `set -e`, expansão — nada disso é medido
 *   aqui. `shellcheck`/`actionlint` não existem nesta máquina (medido
 *   2026-12-12).
 * - **O índice**: o gate lê o disco, não o blob que o `git commit` publica.
 */
export interface Achado {
  /** O caminho relativo à raiz do repo. */
  arquivo: string;
  /** A linha 1-based do comentário. */
  linha: number;
  /** O texto do comentário. */
  texto: string;
}

/** `run: |`, `run: >`, `run: |-`… — como chave de mapa ou como item de lista (`- run: |`). */
const INICIO_BLOCO = /^\s*(?:-\s+)?run:\s*[|>][-+]?\s*$/;

/**
 * Encontra os comentários que caem dentro de uma continuação por `\`.
 *
 * Função pura: o spec mede ela direto, e o gate mede o disco.
 *
 * O bloco escalar vai da linha seguinte ao `run: |` até a primeira linha não
 * vazia com indentação MENOR que a da primeira linha de conteúdo — é a regra do
 * YAML para bloco escalar (a indentação é detectada pela 1ª linha não vazia).
 */
export function detectaContinuacaoComComentario(yaml: string): { linha: number; texto: string }[] {
  const linhas = yaml.split('\n');
  const achados: { linha: number; texto: string }[] = [];

  for (let i = 0; i < linhas.length; i++) {
    if (!INICIO_BLOCO.test(linhas[i] ?? '')) continue;
    let indentacao: number | null = null;

    for (let j = i + 1; j < linhas.length; j++) {
      const linha = linhas[j] ?? '';
      if (linha.trim() === '') continue;
      const indentacaoDaLinha = linha.length - linha.trimStart().length;
      if (indentacao === null) indentacao = indentacaoDaLinha;
      if (indentacaoDaLinha < indentacao) break;

      const anterior = linhas[j - 1] ?? '';
      if (linha.trimStart().startsWith('#') && /\\\s*$/.test(anterior)) {
        achados.push({ linha: j + 1, texto: linha.trim() });
      }
    }
  }

  return achados;
}

/** Os workflows do repo, relativos à raiz — ou `null` quando não há pasta. */
export function listarWorkflows(repoRoot: string): string[] | null {
  let entradas: string[];
  try {
    entradas = readdirSync(join(repoRoot, '.github/workflows'));
  } catch {
    return null;
  }
  const workflows = entradas.filter((n) => /\.ya?ml$/.test(n)).sort();
  return workflows.map((n) => `.github/workflows/${n}`);
}

export function checkWorkflowRunContinuation(opts: { repoRoot: string }): CheckResult {
  const workflows = listarWorkflows(opts.repoRoot);
  if (workflows === null) {
    // Sem pasta de workflows não há o que medir — e verde por ausência é a
    // classe 5 de `guard-classes.md`.
    return {
      ok: true,
      errors: [],
      skipped: true,
      reason: "'.github/workflows' não existe — o gate não mediu nenhum workflow",
    };
  }
  if (workflows.length === 0) {
    return {
      ok: true,
      errors: [],
      skipped: true,
      reason: "'.github/workflows' não tem arquivo .yml/.yaml — o gate não mediu nenhum workflow",
    };
  }

  const erros: string[] = [];
  for (const arquivo of workflows) {
    let conteudo: string;
    try {
      conteudo = readFileSync(join(opts.repoRoot, arquivo), 'utf-8');
    } catch {
      return {
        ok: true,
        errors: erros,
        skipped: true,
        reason: `não consegui ler '${arquivo}' — o gate não mediu esse workflow`,
      };
    }
    for (const achado of detectaContinuacaoComComentario(conteudo)) {
      erros.push(
        `comentário dentro de uma continuação em '${arquivo}:${achado.linha}': '${achado.texto}' — ` +
          `a linha anterior termina em '\\' e o shell comenta o resto do comando; ` +
          `mova o comentário para antes do comando`,
      );
    }
  }

  return { ok: erros.length === 0, errors: erros };
}
