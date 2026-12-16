// tooling/scripts/review-router.ts
//
// pt-BR: Classificador headless do review-router. Recebe paths +
// commits + diff, retorna reviewers despachados baseado na matriz
// de roteamento. Implementação completa virá em Tasks 1.3-1.7.

import * as YAML from 'yaml';

export interface ClassifyInput {
  paths: string[];
  commits: string[];
  diff: string;
}

export interface ClassifyResult {
  domains: string[];
  reviewers: string[];
  evidence: EvidenceItem[];
  /**
   * True se alguma regra de diff_patterns com `blocking: true` matchou.
   * O CLI usa esse flag para propagar exit code 3 (bloqueio de merge).
   */
  blocking: boolean;
  /** True quando o diff passou de DIFF_MAX_LENGTH e o fim não foi lido. */
  truncated: boolean;
}

export interface EvidenceItem {
  signal: 'path_glob' | 'commit_type' | 'diff_pattern';
  pattern: string;
  reviewers_added: string[];
}

export interface PathGlobRule {
  pattern: string;
  reviewers: string[];
  stacks?: string[];
  rationale?: string;
  blocking_if_diff_matches?: string[];
  /**
   * Se true, qualquer match desta regra propaga `blocking=true` para o
   * ClassifyResult final (afinal é o CLI que mapeia isso para exit code 3).
   * Default false. v1.2: gap P1 #1 da matrix Seção 6 resolvido.
   */
  blocking?: boolean;
  /**
   * Domínio semântico da regra (ex: 'agents-specs', 'agents-meta', 'nestjs-domain').
   * Quando presente, propaga para `ClassifyResult.domains[]` (dedupe via Set).
   * Default undefined — regras sem `domain:` continuam funcionando e não
   * contribuem para o array. v1.3: gap P2 #3 da matrix Seção 6 resolvido.
   */
  domain?: string;
}

export interface PathMatch {
  pattern: string;
  reviewers: string[];
  files_matched: string[];
  /** Espelha `PathGlobRule.blocking` da regra que produziu o match. v1.2. */
  blocking: boolean;
  /** Espelha `PathGlobRule.domain` da regra que produziu o match. v1.3. */
  domain?: string;
}

// Converte glob pattern para regex
// pt-BR: usa placeholders para não confundir * com regex special chars;
// primeiro transforma ** -> GLOBSTAR_DBL e * -> GLOBSTAR_SGL, depois
// escapa chars especiais de regex (sem tocar nos placeholders), e
// por fim converte placeholders para quantifiers.
function globToRegex(glob: string): RegExp {
  const P_DBL = '\x00GLOBSTAR_DBL\x00';
  const P_SGL = '\x00GLOBSTAR_SGL\x00';
  const transformed = glob.replace(/\*\*/g, P_DBL).replace(/\*/g, P_SGL);
  const escaped = transformed.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const final = escaped
    .replace(new RegExp(P_DBL, 'g'), '.*')
    .replace(new RegExp(P_SGL, 'g'), '[^/]*');
  return new RegExp(`^${final}$`);
}

export function matchPathGlobs(paths: string[], rules: PathGlobRule[]): PathMatch[] {
  const matches: PathMatch[] = [];
  for (const rule of rules) {
    const regex = globToRegex(rule.pattern);
    const filesMatched = paths.filter((p) => regex.test(p));
    if (filesMatched.length > 0) {
      // `domain` e opcional em `PathMatch` e `exactOptionalPropertyTypes` esta
      // ligado: escrever `domain: rule.domain` com `rule.domain` possivelmente
      // `undefined` nao compila. A chave so entra quando ha dominio — que e o
      // que "opcional" quer dizer, e tambem o que o `toEqual` dos specs ja
      // tratava como igual (ele ignora props `undefined`).
      const m: PathMatch = {
        pattern: rule.pattern,
        reviewers: rule.reviewers,
        files_matched: filesMatched,
        blocking: rule.blocking === true,
      };
      if (rule.domain !== undefined) m.domain = rule.domain;
      matches.push(m);
    }
  }
  return matches;
}

export function classify(
  input: ClassifyInput,
  rules?: {
    path_globs?: PathGlobRule[];
    commit_types?: Record<string, CommitTypeRule>;
    diff_patterns?: DiffPatternRule[];
  },
): ClassifyResult {
  const evidence: EvidenceItem[] = [];
  const reviewers = new Set<string>();
  // pt-BR: v1.3 — domains[] coletado de path_globs rules com campo `domain`
  // opcional (gap P2 #3 da matrix Seção 6). Set garante dedupe.
  const domains = new Set<string>();
  // pt-BR: v1.2 — blocking agora é OR entre path_glob matches e diff_patterns
  // matches (gap P1 #1 da matrix Seção 6). Movido para o topo do escopo para
  // ambas as fontes poderem escrever nele.
  let blocking = false;
  // Do tamanho do diff, não do matcher: sem `diff_patterns` o fim do diff
  // também não foi lido, e o YAML não pode dizer que foi.
  const truncated = input.diff.length > DIFF_MAX_LENGTH;

  if (rules?.path_globs) {
    const pathMatches = matchPathGlobs(input.paths, rules.path_globs);
    for (const m of pathMatches) {
      m.reviewers.forEach((r) => reviewers.add(r));
      if (m.blocking) blocking = true;
      if (m.domain) domains.add(m.domain);
      evidence.push({
        signal: 'path_glob',
        pattern: m.pattern,
        reviewers_added: m.reviewers,
      });
    }
  }

  if (rules?.commit_types) {
    const ctReviewers = matchCommitTypes(input.commits, rules.commit_types);
    ctReviewers.forEach((r) => reviewers.add(r));
    if (ctReviewers.length > 0) {
      const types = input.commits.map((c) => parseCommitType(c).type);
      evidence.push({
        signal: 'commit_type',
        pattern: types.join(','),
        reviewers_added: ctReviewers,
      });
    }
  }

  if (rules?.diff_patterns) {
    const dpResult = matchDiffPatterns(input.diff, rules.diff_patterns);
    dpResult.reviewers.forEach((r) => reviewers.add(r));
    dpResult.evidence.forEach((e) => evidence.push(e));
    if (dpResult.blocking) blocking = true;
  }

  return {
    domains: Array.from(domains),
    reviewers: Array.from(reviewers),
    evidence,
    blocking,
    truncated,
  };
}

export interface ParsedCommit {
  type: string;
  scope?: string;
  breaking: boolean;
  subject: string;
}

const COMMIT_TYPES = [
  'feat',
  'fix',
  'refactor',
  'perf',
  'docs',
  'chore',
  'ci',
  'test',
  'build',
  'style',
];

export function parseCommitType(message: string): ParsedCommit {
  const match = message.match(/^(\w+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/);
  if (match) {
    // Os grupos 1 e 4 sao `\w+` e `.+` (ambos 1+ char), e o grupo 2 e
    // opcional por construcao (`?`) — so ele pode faltar de verdade. O default
    // `''` nos outros mantem o tipo estrito sem mudar o resultado: `includes('')`
    // e falso (-> `'chore'`) e `''` nunca chega a `subject` porque `(.+)` casa.
    const [, type = '', scope, bang, subject = ''] = match;
    const validType = COMMIT_TYPES.includes(type) ? type : 'chore';
    const parsed: ParsedCommit = { type: validType, breaking: !!bang, subject };
    if (scope !== undefined) parsed.scope = scope;
    return parsed;
  }
  const fallback: ParsedCommit = { type: 'chore', breaking: false, subject: message };
  return fallback;
}

export interface CommitTypeRule {
  reviewers_added?: string[];
  may_skip?: string[];
  conditional?: Array<{ if_path_matches: string; reviewers_added: string[] }>;
  rationale?: string;
}

export function matchCommitTypes(
  commits: string[],
  rules: Record<string, CommitTypeRule>,
): string[] {
  const reviewers = new Set<string>();
  for (const msg of commits) {
    const parsed = parseCommitType(msg);
    const rule = rules[parsed.type];
    if (rule?.reviewers_added) {
      rule.reviewers_added.forEach((r) => reviewers.add(r));
    }
  }
  return Array.from(reviewers);
}

export interface DiffPatternRule {
  regex: string;
  reviewers_added: string[];
  blocking?: boolean;
  rationale?: string;
}

export interface DiffMatchResult {
  reviewers: string[];
  blocking: boolean;
  truncated: boolean;
  evidence: EvidenceItem[];
}

// Limite de caracteres (UTF-16 code units) para o diff processado pelo matcher.
// Diff maior é truncado e marcado como truncated=true; reviewers podem re-rodar
// localmente com diff completo se necessário.
const DIFF_MAX_LENGTH = 50_000;

export function matchDiffPatterns(diff: string, rules: DiffPatternRule[]): DiffMatchResult {
  const reviewers = new Set<string>();
  let blocking = false;
  let truncated = false;
  let effectiveDiff = diff;

  if (diff.length > DIFF_MAX_LENGTH) {
    effectiveDiff = diff.slice(0, DIFF_MAX_LENGTH);
    truncated = true;
  }

  const evidence: EvidenceItem[] = [];

  for (const rule of rules) {
    let regex: RegExp;
    try {
      regex = new RegExp(rule.regex, 'gm');
    } catch {
      continue; // skip invalid regex
    }
    if (regex.test(effectiveDiff)) {
      rule.reviewers_added.forEach((r) => reviewers.add(r));
      if (rule.blocking) blocking = true;
      evidence.push({
        signal: 'diff_pattern',
        pattern: rule.regex,
        reviewers_added: rule.reviewers_added,
      });
    }
  }

  return { reviewers: Array.from(reviewers), blocking, truncated, evidence };
}

export interface Matrix {
  path_globs?: PathGlobRule[];
  commit_types?: Record<string, CommitTypeRule>;
  diff_patterns?: DiffPatternRule[];
  skip_rules?: Record<string, { skip_if: string[]; rationale?: string }>;
  always_on?: string[];
}

/**
 * Regex global para extrair blocos YAML de markdown. Captura o conteúdo
 * entre ```yaml e ``` em grupo 1. Exportado para reuso no lint-review-routing.
 */
export const YAML_BLOCK_RE = /```yaml\n([\s\S]*?)```/g;

/**
 * Como o YAML chamaria o tipo, em português — o nome vai para a mensagem de erro
 * que o lint mostra, e `typeof` sozinho diz "object" tanto para um mapa quanto
 * para o `null` que `YAML.parse('')` devolve.
 */
export function nomeDoTipoYaml(valor: unknown): string {
  if (valor === null) return 'nulo (bloco vazio)';
  if (Array.isArray(valor)) return 'lista';
  const t = typeof valor;
  if (t === 'object') return 'mapa';
  return t === 'string' ? 'texto' : t === 'number' ? 'número' : t === 'boolean' ? 'booleano' : t;
}

/** Bloco que o YAML aceitou, mas que não virou mapa de regras. */
export interface BlocoNaoMapa {
  /** Posição do bloco no documento, contada a partir de 1. */
  bloco: number;
  /** O que o YAML devolveu no lugar do mapa. */
  tipo: string;
}

/** Bloco que o YAML recusou. */
export interface BlocoInvalido {
  bloco: number;
  motivo: string;
}

export interface MatrizCarregada {
  matrix: Matrix;
  /** Blocos que o YAML recusou — `matrix` não recebeu nada deles. */
  invalidos: BlocoInvalido[];
  /** Blocos que parsearam, mas não como mapa — o mais silencioso dos três. */
  naoMapas: BlocoNaoMapa[];
}

/**
 * Extrai blocos YAML de markdown e merge em objeto Matrix, **contando o que
 * ficou de fora**.
 *
 * Por que o diagnóstico: `loadMatrix` engole o erro de YAML bloco a bloco, e o
 * lint só olhava o resultado. Um bloco que parseia como lista/escalar entrava
 * em `Object.assign({}, ['a'])` e virava `{0: 'a'}` — matriz **não vazia**,
 * nenhuma regra, nenhuma complaint. Quem consumisse essa matriz tinha um gate
 * que passou sem ter medido nada (medido 2026-10-08, ver
 * `lint-review-routing.spec.ts`). O runtime não muda: `loadMatrix` continua
 * devolvendo só a matriz.
 *
 * Comportamento: blocos em ordem; chaves duplicadas têm o valor do ÚLTIMO bloco
 * (Object.assign). Arrays (path_globs, diff_patterns) são sobrescritos inteiros
 * — não concatena. Para evitar perda de regras, mantenha no máximo 1 bloco por
 * chave (path_globs, commit_types, diff_patterns).
 */
export function loadMatrixComDiagnostico(markdown: string): MatrizCarregada {
  const invalidos: BlocoInvalido[] = [];
  const naoMapas: BlocoNaoMapa[] = [];
  const result: Matrix = {};
  let bloco = 0;

  for (const match of markdown.matchAll(YAML_BLOCK_RE)) {
    bloco += 1;
    const yamlContent = match[1] ?? '';
    let parsed: unknown;
    try {
      parsed = YAML.parse(yamlContent);
    } catch (e) {
      invalidos.push({ bloco, motivo: e instanceof Error ? e.message : String(e) });
      continue;
    }
    // `typeof null === 'object'` e array também passa: sem estas duas checagens
    // o `Object.assign` abaixo transforma lista e escalar em matriz fantasma.
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      naoMapas.push({ bloco, tipo: nomeDoTipoYaml(parsed) });
      continue;
    }
    Object.assign(result, parsed as Matrix);
  }

  return { matrix: result, invalidos, naoMapas };
}

/**
 * @param markdown Conteúdo markdown com 0+ blocos ```yaml ... ```
 * @returns Matrix parcial (apenas chaves presentes nos blocos válidos)
 */
export function loadMatrix(markdown: string): Matrix {
  return loadMatrixComDiagnostico(markdown).matrix;
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('FATAL:', err.message);
    process.exit(1);
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const pathsFile = args.find((a) => a.startsWith('--paths='))?.split('=')[1];
  const matrixFile = args.find((a) => a.startsWith('--matrix='))?.split('=')[1];
  const outputFile = args.find((a) => a.startsWith('--output='))?.split('=')[1];
  const commitsFile = args.find((a) => a.startsWith('--commits='))?.split('=')[1];

  if (!pathsFile || !matrixFile) {
    console.error(
      'Usage: review-router.ts --paths=<file> --matrix=<file> [--commits=<file>] [--output=<file>]',
    );
    process.exit(2);
  }

  const fs = await import('node:fs');
  const pathsContent = fs.readFileSync(pathsFile, 'utf-8');
  const paths = pathsContent.split('\n').filter((p) => p.trim());
  const diff = await readStdin();
  const matrixContent = fs.readFileSync(matrixFile, 'utf-8');

  const matrix = loadMatrix(matrixContent);
  const commits = commitsFile
    ? fs
        .readFileSync(commitsFile, 'utf-8')
        .split('\n')
        .filter((c) => c.trim())
    : [];
  const result = classify({ paths, commits, diff }, matrix);

  const yamlOutput = YAML.stringify(result);
  if (outputFile) {
    fs.writeFileSync(outputFile, yamlOutput);
  } else {
    console.log(yamlOutput);
  }

  // Exit code 3 = blocking review needed (diff_patterns match com blocking=true).
  // Consumidores (CI, pre-commit) podem failar o push e exigir re-review humana.
  process.exit(result.blocking ? 3 : 0);
}

async function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data));
  });
}
