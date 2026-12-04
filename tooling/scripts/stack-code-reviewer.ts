// tooling/scripts/stack-code-reviewer.ts
//
// pt-BR: Agent que aplica regras de qualidade por stack. Roda em
// pre-commit, pre-push, CI (review-stack.yml). Reporta findings em
// JSON + console, e sai com código 1 quando há blocker.
//
// Uso:
//   tsx tooling/scripts/stack-code-reviewer.ts --files="a.ts\nb.ts" --mode=pre-push --out-file=report.json

import { readFileSync, writeFileSync } from 'node:fs';
import { detectStacksBatch, type Stack } from './lib/stack-detector.js';

type Severity = 'blocker' | 'major' | 'minor' | 'info';

interface Finding {
  severity: Severity;
  category: string;
  rule: string;
  file: string;
  line?: number;
  description: string;
  evidence: string;
  recommendation: string;
  references: string[];
}

interface ReviewReport {
  approved: boolean;
  scope: {
    files_reviewed: number;
    stacks_detected: Stack[];
    rules_applied: number;
  };
  summary: string;
  findings: Finding[];
  metrics: { findings_by_severity: Record<Severity, number> };
}

const DDD_BLOCKED_IMPORTS = [
  /^@nestjs\//,
  /^@prisma\//,
  /^prisma\//,
  /class-validator/,
  /class-transformer/,
  /^reflect-metadata$/,
  /^rxjs$/,
  // SKILL.md:58 — `domain/` nao pode importar arquivos da camada de
  // adaptacao. Mesmo padrao do gate ESLint (no-domain-imports-from-infra.js),
  // para que os 2 gates nao discordem sobre o mesmo arquivo.
  /\/infrastructure\//,
  // O PREFIXO e o que se bloqueia: travar cada builtin seria uma lista que
  // envelhece a cada `node:*` novo. Antes o gate era cego a todos eles — um
  // `import { readFileSync } from 'node:fs'` no nucleo passava limpo. A
  // excecao e por modulo (abaixo), nao por extensao de arquivo: um `.spec.ts`
  // sob domain/ que importe framework continua sendo blocker.
  /^node:/,
];

/**
 * pt-BR: unicos builtins `node:` liberados em `domain/`. Criterio: **sem I/O e
 * sem adapter** — computacao pura ou entropia, que o nucleo pode ter sem se
 * acoplar a maquina.
 *
 * Medido no disco (2026-10-13): existem exatamente 2 imports `node:` sob
 * qualquer `domain/` no repo, e os 2 sao destes. Repo inteiro usa 12 builtins
 * `node:` distintos; os outros 10 (fs, path, child_process, os, url, net, …)
 * fazem I/O ou conversam com o processo — e seguem bloqueados.
 *
 *   - `node:crypto` — `user-id.vo.ts` gera UUIDv7 a partir de entropia.
 *   - `node:util`   — `password-hash.vo.spec.ts` usa `inspect` para afirmar
 *                      que `PasswordHash.toString()` devolve `'[redacted]'`.
 *
 * Ao acrescentar aqui, registre o arquivo real que justifica, como as 2 acima.
 */
const DDD_PERMITIDOS_NODE = new Set(['node:crypto', 'node:util']);

// pt-BR: regra do spec §1 ("Domain puro") só vale para arquivos cujo path
// contém '/domain/' como componente de diretório. Sem esse gate, qualquer
// arquivo (ex.: test/e2e/*) que importe @nestjs/testing vira blocker falso.
function isDomainFile(file: string): boolean {
  return /(^|[\\/])domain([\\/]|$)/.test(file);
}

function checkDomain(file: string, content: string): Finding[] {
  const findings: Finding[] = [];
  if (!isDomainFile(file)) return findings;
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    const m = /^import .* from ['"]([^'"]+)['"]/.exec(line);
    if (!m) return;
    const src = m[1] ?? '';
    if (DDD_PERMITIDOS_NODE.has(src)) return;
    if (DDD_BLOCKED_IMPORTS.some((re) => re.test(src))) {
      findings.push({
        severity: 'blocker',
        category: 'ddd-purity',
        rule: 'ddd-h1-no-framework-imports-in-domain',
        file,
        line: idx + 1,
        description: `domain/ importa '${src}' — viola pureza do núcleo`,
        evidence: line.trim(),
        recommendation: 'Mover para infrastructure/ ou application/',
        references: [
          'docs/superpowers/specs/2026-09-21-cadastro-usuario-com-auditoria-01-arquitetura-ddd-hexagonal.md §1',
        ],
      });
    }
  });
  return findings;
}

/**
 * Models que NÃO têm ciclo de vida de negócio — e que, por isso, não têm
 * `createdAt`/`updatedAt`/`version`.
 *
 * ⚠️ A lista é EXPLICITA e nomeada, e não um sufixo: um sufixo novo seria
 * uma regra invisível (ninguém lê a lista dos modelos isentos, e o nome
 * teria de carregar o conceito). Cada entrada declara o MOTIVO — a exceção
 * só vale se o motivo estiver escrito.
 *
 * - `ChaveDeAssinatura` (#134): é uma tabela de SEGREDO. O que muda nela é
 *   o segredo, e a troca é uma operação do dono do banco (a migration
 *   `20261020000004` semeia o segredo com `gen_random_bytes`), não um
 *   `UPDATE` da aplicação. Um `updatedAt` aqui seria um campo que mente.
 * - `RefreshToken` (#132): o que muda na linha é `revoked_at`, e a
 *   transição (ativo → revogado) acontece UMA vez. `version` seria um
 *   contador que ninguém lê — e `updatedAt` duplicaria `revoked_at`.
 * - `IdempotencyKey` (2026-11-10 — conformidade do system design): o que
 *   muda na linha é a RESPOSTA guardada, e a transição (reservada → com
 *   resposta) acontece UMA vez. `version` seria um contador que ninguém lê,
 *   e `updatedAt` duplicaria o `created_at` da reserva.
 * - `TentativaDeLogin` (#182 — lockout por conta): a linha é um CONTADOR
 *   dentro de uma janela, e o que muda nela é o próprio `tentativas` — o
 *   número que ela guarda. `version` seria um contador que ninguém lê (o
 *   contador É a versão), e `createdAt`/`updatedAt` duplicariam
 *   `janela_iniciada_em`/`ultima_tentativa_em`, que são as duas instantes
 *   que a janela precisa.
 * - `EnvioPorDestinatario` (revisão do PR #208 — limite de envio por
 *   destinatário): a linha é o REGISTRO de um envio dentro de uma janela, e
 *   ela nunca é atualizada — nasce e é apagada quando sai da janela.
 *   `updatedAt`/`version` seriam campos que ninguém lê, e `createdAt`
 *   duplicaria `criado_em`.
 */
const MODELS_SEM_CICLO_DE_VIDA = new Set([
  'ChaveDeAssinatura',
  'RefreshToken',
  'IdempotencyKey',
  'TentativaDeLogin',
  'EnvioPorDestinatario',
]);

function checkPrisma(file: string, content: string): Finding[] {
  const findings: Finding[] = [];
  if (!file.endsWith('schema.prisma')) return findings;

  const modelRe = /^model\s+(\w+)\s*\{([\s\S]*?)\n\}/gm;
  let m: RegExpExecArray | null;
  while ((m = modelRe.exec(content)) !== null) {
    const name = m[1];
    const body = m[2];
    // `=== undefined`, e não `!`: `[\s\S]*?` casa string vazia, então
    // `model Empty {\n}` produz body `''` — que é falsy, mas EXISTE. Com `!`
    // o model sumia do laço inteiro (medido 2026-10-08: 3 blockers no HEAD,
    // 0 com o `!`), e é o model sem campo nenhum o que mais precisa da regra.
    if (name === undefined || body === undefined) continue;
    const isAux = name.endsWith('History') || name.endsWith('Archive');
    if (isAux) continue;
    if (MODELS_SEM_CICLO_DE_VIDA.has(name)) continue;
    const needs = [
      { field: 'createdAt', re: /createdAt\s+DateTime/ },
      { field: 'updatedAt', re: /updatedAt\s+DateTime/ },
      { field: 'version', re: /version\s+Int/ },
    ];
    for (const { field, re } of needs) {
      if (!re.test(body)) {
        findings.push({
          severity: 'blocker',
          category: 'audit-fields',
          rule: 'prisma-required-audit-fields',
          file,
          description: `Model '${name}' sem campo obrigatório '${field}'`,
          evidence: body.slice(0, 100),
          recommendation: `Adicionar '${field}' ao model.`,
          references: [
            'docs/superpowers/specs/2026-09-21-cadastro-usuario-com-auditoria-02-modelo-dados.md',
          ],
        });
      }
    }
  }
  return findings;
}

function checkNestController(file: string, content: string): Finding[] {
  const findings: Finding[] = [];
  if (!/\.controller\.ts$/.test(file)) return findings;
  if (!/^import\s/m.test(content) || !/^import\s.*@nestjs\/common/m.test(content)) return findings;
  if (!/@Controller\(/.test(content)) {
    findings.push({
      severity: 'blocker',
      category: 'nestjs',
      rule: 'nestjs-controller-required',
      file,
      description: 'Arquivo controller.ts sem @Controller() decorator',
      evidence: '(primeiros 200 chars)',
      recommendation: 'Adicionar @Controller("rota")',
      references: [],
    });
  }
  return findings;
}

function checkNextImage(file: string, content: string): Finding[] {
  const findings: Finding[] = [];
  if (!/\.(tsx|jsx)$/.test(file)) return findings;
  if (/^\s*<img\s/.test(content)) {
    findings.push({
      severity: 'major',
      category: 'nextjs',
      rule: 'nextjs-img-vs-image',
      file,
      description: '<img> detectado; usar next/image',
      evidence: '<img',
      recommendation: 'Substituir por <Image> de next/image',
      references: [],
    });
  }
  return findings;
}

export function reviewFiles(files: string[]): ReviewReport {
  const findings: Finding[] = [];
  const stacks = new Set<Stack>();
  for (const f of files) {
    let content: string;
    try {
      content = readFileSync(f, 'utf-8');
    } catch {
      continue;
    }
    for (const s of detectStacksBatch([f])[0]?.stacks ?? []) stacks.add(s);
    findings.push(...checkDomain(f, content));
    findings.push(...checkPrisma(f, content));
    findings.push(...checkNestController(f, content));
    findings.push(...checkNextImage(f, content));
  }

  const counts: Record<Severity, number> = {
    blocker: 0,
    major: 0,
    minor: 0,
    info: 0,
  };
  for (const f of findings) counts[f.severity]++;

  const blockers = counts.blocker;
  const majors = counts.major;
  const approved = blockers === 0 && majors <= 3;

  return {
    approved,
    scope: {
      files_reviewed: files.length,
      stacks_detected: Array.from(stacks),
      rules_applied: 4,
    },
    summary: `${findings.length} finding(s) — ${blockers} blocker, ${majors} major`,
    findings,
    metrics: { findings_by_severity: counts },
  };
}

function parseArgs(): {
  files: string[];
  mode: string;
  outFile: string;
} {
  const args = process.argv.slice(2);
  const opts: Record<string, string> = {};
  for (const a of args) {
    // Default no destructure, e não `if (k === undefined) continue`: MEDIDO
    // 2026-10-08, `''.split('=')` devolve `['']`, então a chave NUNCA é
    // `undefined` — o guard era inerte e o `?? 'true'` já cobre o valor ausente.
    // O default abaixo é o valor real em runtime, escrito como tal.
    const [k = '', v] = a.replace(/^--/, '').split('=');
    opts[k] = v ?? 'true';
  }
  // MEDIDO 2026-10-15: via `pnpm run` (o `pnpm stack:review` do
  // review-stack.yml) o pnpm converte o newline do argv na PAR de caracteres
  // `\n`, então `split('\n')` devolvia 1 item: o reviewer rodava sobre um
  // caminho inexistente e reportava verde. Aceita as duas formas.
  const files = (opts['files'] ?? '').split(/\\n|\n/).filter(Boolean);
  return {
    files,
    mode: opts['mode'] ?? 'pre-commit',
    outFile: opts['out-file'] ?? 'stack-review-report.json',
  };
}

function main(): void {
  const { files, mode, outFile } = parseArgs();
  if (files.length === 0) {
    console.log('✓ Nenhum arquivo para revisar');
    return;
  }
  const report = reviewFiles(files);
  writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(`[stack-code-reviewer] mode=${mode} files=${files.length}`);
  console.log(report.summary);
  for (const f of report.findings) {
    console.log(`  [${f.severity}] ${f.file}${f.line ? ':' + f.line : ''} — ${f.description}`);
  }
  if (!report.approved) {
    console.error(`✗ Não aprovado (blocker=${report.metrics.findings_by_severity.blocker})`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
