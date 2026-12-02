// tooling/scripts/supervisao-subagents.ts
//
// pt-BR: o INSTRUMENTO da supervisão do trabalho dos subagents.
//
// MEDIDO 2026-12-02 (PR #206): 4 subagents despachados em paralelo
// devolveram 2 achados limpos, 2 ficaram **sem falar** (a última entrada do
// transcript é `api-request` — o sinal que a convenção `subagents.md` §4.1
// nomeia), 8 tool calls voltaram `is_error`, e **2 das 4 saídas foram
// neutralizadas pelo harness** com o aviso
// "subagent output matched instruction-shaped pattern(s): settings-json".
// A causa do aviso era o conteúdo do relatório: os dois reviewers **colaram o
// `~/.claude/settings.json`** (com `ANTHROPIC_AUTH_TOKEN` dentro) no texto.
//
// A regra que este script instrumenta (a convenção `subagents.md` §8) diz que
// o trabalho dos agents é supervisionado periodicamente, que todo erro medido
// é CORRIGIDO e que a CORREÇÃO vira registro (memória + ledger) para o erro
// não voltar. Este arquivo é a metade "medido": sem ele, a regra é prosa.
//
// O QUE ESTE SCRIPT **NÃO** É:
//   - um gate do CI — o transcript vive FORA do repo (no diretório de
//     projeto do Claude Code), então nenhum job do GitHub o lê. O preço está
//     declarado na convenção, não escondido;
//   - um veredito sobre a QUALIDADE do achado — ele mede SINAIS (o agente
//     falou? estourou o prazo? a tool falhou? o relatório ecoou credencial?).
//
// Uso:
//   pnpm supervisao:subagents
//   pnpm supervisao:subagents --out=.agents/runs/supervisao-<ts>.md

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** O prazo MÁXIMO da tabela de papéis da convenção `subagents.md` §2. */
export const PRAZO_MAXIMO_SEGUNDOS = 10 * 60;

/**
 * Os marcadores cujo eco num relatório é o defeito que o harness sinalizou.
 *
 * ⚠️ `ANTHROPIC_AUTH_TOKEN` e `GITHUB_PERSONAL_ACCESS_TOKEN` são os NOMES das
 * chaves — o suficiente para acusar o eco. O valor nunca é procurado: o
 * objetivo é pegar o relatório que **copiou o arquivo**, não o token.
 *
 * ⚠️ `"env": {` é a FORMA do objeto de configuração — e é a que o harness
 * classificou como "instruction-shaped". Um relatório que a cita carrega
 * dentro de si a credencial que o `settings.json` tem.
 */
export const MARCADORES_DE_CREDENCIAL = [
  'ANTHROPIC_AUTH_TOKEN',
  'GITHUB_PERSONAL_ACCESS_TOKEN',
  '"env": {',
  '"env":{',
] as const;

/** Um achado da supervisão, com a classe e onde ela está. */
export interface Achado {
  agentId: string;
  classe: 'agente-sem-falar' | 'prazo-estourado' | 'erro-de-tool' | 'eco-de-credencial';
  detalhe: string;
  /** A linha do transcript onde o sinal aparece (1-based), quando há uma. */
  linha?: number;
}

/** O que a leitura de um transcript mede. */
export interface AnaliseDeTranscript {
  agentId: string;
  entradas: number;
  /** O agente produziu alguma mensagem de texto? */
  falou: boolean;
  /** O tipo da ÚLTIMA entrada — `api-request` = nunca chegou a falar. */
  ultimoTipo: string;
  duracaoSegundos: number;
  errosDeTool: number;
  primeiraMensagemDeErro?: string | undefined;
  /** Os marcadores de credencial achados nos blocos de texto do agente. */
  marcadores: string[];
}

/** O tipo de uma entrada do transcript, com o texto que ela carrega. */
interface Entrada {
  type: string;
  timestamp?: string | undefined;
  /** O id do subagent — está no NÍVEL DEIXO de `message`, em cada entrada. */
  agentId: string;
  /** O texto que o AGENTE escreveu (blocos `text` de uma entrada `assistant`). */
  textoDoAgente: string;
  /** O conteúdo de uma resposta de tool que voltou com `is_error`. */
  erroDeTool?: string | undefined;
}

/**
 * Lê UMA linha do JSONL do transcript.
 *
 * O transcript é do harness (Claude Code) — um formato que este repo não
 * controla. A leitura é **tolerante**: campo ausente é campo vazio, e uma
 * linha ilegível é pulada. Um transcript que mudou de formato não pode
 * derrubar o instrumento — ele reporta menos, e o relatório diz o que não
 * mediu.
 */
export function lerEntrada(linha: string): Entrada | null {
  let cru: unknown;
  try {
    cru = JSON.parse(linha);
  } catch {
    return null;
  }
  if (typeof cru !== 'object' || cru === null) return null;
  const registro = cru as Record<string, unknown>;
  const tipo = typeof registro['type'] === 'string' ? registro['type'] : '';
  const timestamp = typeof registro['timestamp'] === 'string' ? registro['timestamp'] : undefined;
  const agentId = typeof registro['agentId'] === 'string' ? registro['agentId'] : '';

  const mensagem = registro['message'];
  const conteudo =
    typeof mensagem === 'object' && mensagem !== null
      ? (mensagem as Record<string, unknown>)['content']
      : undefined;

  let textoDoAgente = '';
  let erroDeTool: string | undefined;

  if (typeof conteudo === 'string') {
    textoDoAgente = conteudo;
  } else if (Array.isArray(conteudo)) {
    for (const bloco of conteudo) {
      if (typeof bloco !== 'object' || bloco === null) continue;
      const b = bloco as Record<string, unknown>;
      if (b['type'] === 'text' && typeof b['text'] === 'string') {
        textoDoAgente += `${b['text']}\n`;
      }
      if (b['type'] === 'tool_result' && b['is_error'] === true) {
        const conteudoInterno = b['content'];
        erroDeTool =
          typeof conteudoInterno === 'string'
            ? conteudoInterno
            : Array.isArray(conteudoInterno)
              ? conteudoInterno
                  .map((c) =>
                    typeof c === 'object' && c !== null
                      ? String((c as Record<string, unknown>)['text'] ?? '')
                      : '',
                  )
                  .join('\n')
              : String(conteudoInterno ?? '');
      }
    }
  }

  return { type: tipo, timestamp, agentId, textoDoAgente, erroDeTool };
}

/** Os marcadores de credencial presentes num texto. */
export function detectarMarcadores(texto: string): string[] {
  return MARCADORES_DE_CREDENCIAL.filter((m) => texto.includes(m));
}

/**
 * Analisa um transcript inteiro (o conteúdo do arquivo, linha a linha).
 *
 * ⚠️ A "última entrada" é a do FIM do arquivo — e é ela que diz se o agente
 * chegou a falar. Um transcript que termina em `api-request` é um agente que
 * **não falou** (a convenção `subagents.md` §4.1): ele pode estar working,
 * pode estar morto de cota, e nenhum dos dois se distingue pelo transcript.
 */
export function analisarTranscript(conteudo: string): AnaliseDeTranscript {
  const linhas = conteudo.split('\n').filter((l) => l.trim() !== '');
  const entradas: { entrada: Entrada; numero: number }[] = [];
  for (const [i, linha] of linhas.entries()) {
    const entrada = lerEntrada(linha);
    if (entrada) entradas.push({ entrada, numero: i + 1 });
  }

  // O `agentId` está em TODA entrada — e nem toda entrada o traz (a primeira
  // é `user`). Pegar o PRIMEIRO que o traz é o que resolve: o id do subagent
  // é o mesmo em todas.
  const agentId = entradas.find((e) => e.entrada.agentId !== '')?.entrada.agentId ?? '';

  const falou = entradas.some((e) => e.entrada.textoDoAgente.trim() !== '');
  const ultimoTipo = entradas.at(-1)?.entrada.type ?? '';

  const primeiro = entradas.find((e) => e.entrada.timestamp)?.entrada.timestamp;
  const ultimo = [...entradas].reverse().find((e) => e.entrada.timestamp)?.entrada.timestamp;
  let duracaoSegundos = 0;
  if (primeiro && ultimo) {
    const t1 = Date.parse(primeiro);
    const t2 = Date.parse(ultimo);
    if (Number.isFinite(t1) && Number.isFinite(t2)) {
      duracaoSegundos = Math.max(0, Math.round((t2 - t1) / 1000));
    }
  }

  const erros = entradas.filter((e) => e.entrada.erroDeTool !== undefined);
  const marcadores = new Set<string>();
  for (const { entrada } of entradas) {
    for (const m of detectarMarcadores(entrada.textoDoAgente)) marcadores.add(m);
  }

  return {
    agentId,
    entradas: entradas.length,
    falou,
    ultimoTipo,
    duracaoSegundos,
    errosDeTool: erros.length,
    primeiraMensagemDeErro: erros[0]?.entrada.erroDeTool?.slice(0, 300),
    marcadores: [...marcadores],
  };
}

/**
 * Os achados de um transcript.
 *
 * ⚠️ `agente-sem-falar` e `prazo-estourado` são **sinais de suspeita**, não
 * de defeito: um agent que roda 11 min e fala no fim pode estar fazendo bom
 * trabalho. Por isso o relatório diz "achado" e o operador decide — o script
 * não julga a qualidade, ele garante que ninguém olhe o silêncio como se
 * fosse sucesso.
 */
export function acharNaAnalise(analise: AnaliseDeTranscript): Achado[] {
  const achados: Achado[] = [];

  if (!analise.falou) {
    achados.push({
      agentId: analise.agentId,
      classe: 'agente-sem-falar',
      detalhe:
        `a última entrada do transcript é "${analise.ultimoTipo}" e nenhuma mensagem ` +
        `de texto foi produzida — o agente não falou (working, morto de cota ou ` +
        `interrompido: o transcript não distingue)`,
    });
  }

  if (analise.duracaoSegundos > PRAZO_MAXIMO_SEGUNDOS) {
    achados.push({
      agentId: analise.agentId,
      classe: 'prazo-estourado',
      detalhe:
        `${analise.duracaoSegundos}s de transcript, acima do prazo máximo de ` +
        `${PRAZO_MAXIMO_SEGUNDOS}s (convenção \`subagents.md\` §2)`,
    });
  }

  if (analise.errosDeTool > 0) {
    achados.push({
      agentId: analise.agentId,
      classe: 'erro-de-tool',
      detalhe:
        `${analise.errosDeTool} tool call(s) voltaram com erro — ` +
        `primeiro: ${(analise.primeiraMensagemDeErro ?? '(sem texto)').split('\n')[0]}`,
    });
  }

  if (analise.marcadores.length > 0) {
    achados.push({
      agentId: analise.agentId,
      classe: 'eco-de-credencial',
      detalhe:
        `o relatório do agente ecoou ${analise.marcadores.length} marcador(es) de ` +
        `credencial (${analise.marcadores.join(', ')}) — o harness classifica ` +
        `isso como conteúdo instruction-shaped e NEUTRALIZA a saída`,
    });
  }

  return achados;
}

/**
 * O diretório onde o harness grava os transcripts dos subagents.
 *
 * A derivação é a MESMA da do diretório de memória (a convenção
 * `retrospective-capture.md` §"Destino canônico do result file"): o slug
 * descreve o REPOSITÓRIO, e vem do `git rev-parse --show-toplevel` com `/`
 * virando `-`.
 *
 * ⚠️ `env -u GIT_DIR` não é estilo: o git exporta `GIT_DIR` para todo hook
 * que dispara, e com ele definido o `git rev-parse --show-toplevel` devolve o
 * CWD em vez da raiz.
 *
 * ⚠️ O harness grava UM NÍVEL A MAIS: o path real é
 * `~/.claude/projects/<slug>/<session-id>/subagents/` — o session-id é uma
 * pasta por sessão. MEDIDO 2026-12-02: a derivação sem o session-id aponta
 * para um diretório que **não existe**, e o instrumento reporta "nada
 * medido" — que é o estado certo para "não achei", mas o estado ERRADO para
 * "olhei e não vi". Por isso a função devolve a **raiz** do projeto, e quem
 * lê percorre as sessões.
 */
export function derivarDiretorioDeSubagents(repoRoot: string, home: string): string {
  const slug = repoRoot.replace(/^\//, '').replace(/\//g, '-');
  return join(home, '.claude', 'projects', `-${slug}`);
}

/**
 * Os transcripts de subagent de uma sessão do repo.
 *
 * ⚠️ A busca é por session-id porque o harness não grava o transcript do
 * subagent num lugar estável: cada sessão tem a sua pasta. Sem percorrer
 * todas, o instrumento mediria a sessão anterior e diria "tudo bem" sobre
 * um despacho que acabou de acontecer.
 *
 * ⚠️ **A SESSÃO É O FILTRO.** MEDIDO 2026-12-02: o repo tinha 40 transcripts
 * de sessões PASSADAS, e o relatório somava os erros delas com os de agora —
 * um relatório que acusa 200 erros de duas semanas atrás não é um relatório
 * do trabalho atual. O filtro é o session-id, e o padrão é a sessão mais
 * recente (a que tem o transcript com o mtime mais novo).
 */
export function listarTranscripts(raizDoProjeto: string, sessao?: string): string[] {
  if (!existsSync(raizDoProjeto)) return [];

  // Cada sessão é uma pasta; a de um subagent tem `subagents/` dentro.
  const sessoes: { id: string; mtime: number }[] = [];
  for (const dirSessao of readdirSync(raizDoProjeto)) {
    const dir = join(raizDoProjeto, dirSessao, 'subagents');
    if (!existsSync(dir)) continue;
    let mtime = 0;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.jsonl')) continue;
      mtime = Math.max(mtime, statSync(join(dir, f)).mtimeMs);
    }
    sessoes.push({ id: dirSessao, mtime });
  }

  const alvo = sessao
    ? sessoes.filter((s) => s.id === sessao)
    : sessoes.filter((s) => s.mtime === Math.max(...sessoes.map((x) => x.mtime)));
  if (alvo.length === 0) return [];

  const arquivos: string[] = [];
  for (const s of alvo) {
    const dir = join(raizDoProjeto, s.id, 'subagents');
    for (const f of readdirSync(dir)) {
      if (f.endsWith('.jsonl')) arquivos.push(join(dir, f));
    }
  }
  return arquivos.sort();
}

/** A raiz do repo, derivada do git (com `GIT_DIR` fora do ambiente). */
export function raizDoRepo(cwd: string = process.cwd()): string {
  const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_DIR: undefined },
  });
  return out.trim();
}

/** O resultado da supervisão de um diretório de transcripts. */
export interface Supervisao {
  diretorio: string;
  /** `null` quando o diretório não existe — nada foi medido. */
  transcripts: AnaliseDeTranscript[] | null;
  achados: Achado[];
}

/**
 * Supervisiona os transcripts de subagent de um projeto.
 *
 * ⚠️ A DERIVAÇÃO é a raiz do projeto (o slug do repo), e a busca percorre as
 * SESSÕES dentro dela — MEDIDO 2026-12-02: o path real tem o session-id no
 * meio, e procurar só em `<slug>/subagents/` devolve "não existe" para um
 * repo que tem 40 transcripts gravados.
 */
export function supervisionar(raizDoProjeto: string): Supervisao {
  if (!existsSync(raizDoProjeto)) {
    return { diretorio: raizDoProjeto, transcripts: null, achados: [] };
  }
  const arquivos = listarTranscripts(raizDoProjeto);
  const transcripts = arquivos.map((f) => analisarTranscript(readFileSync(f, 'utf8')));
  return {
    diretorio: raizDoProjeto,
    transcripts,
    achados: transcripts.flatMap((t) => acharNaAnalise(t)),
  };
}

/** O relatório em markdown. */
export function formatarRelatorio(supervisao: Supervisao): string {
  const linhas: string[] = [];
  linhas.push('# Supervisão dos subagents');
  linhas.push('');
  if (supervisao.transcripts === null) {
    linhas.push(
      `⚠️ **Nada foi medido**: o diretório \`${supervisao.diretorio}\` não existe — ` +
        `o harness não gravou transcript de subagent nesta sessão.`,
    );
    return linhas.join('\n');
  }

  linhas.push(`Diretório: \`${supervisao.diretorio}\``);
  linhas.push('');
  linhas.push('| agent | falou | entradas | duração | erros de tool | eco de credencial |');
  linhas.push('|---|---|---|---|---|---|');
  for (const t of supervisao.transcripts) {
    linhas.push(
      `| \`${t.agentId || '(sem id)'}\` | ${t.falou ? 'sim' : '**NÃO**'} | ${t.entradas} | ` +
        `${t.duracaoSegundos}s | ${t.errosDeTool} | ${t.marcadores.length} |`,
    );
  }
  linhas.push('');

  if (supervisao.achados.length === 0) {
    linhas.push(
      '**Nenhum achado** — todo agent falou, dentro do prazo, sem erro de tool, ' +
        'sem eco de credencial.',
    );
    return linhas.join('\n');
  }

  linhas.push(`## Achados (${supervisao.achados.length})`);
  linhas.push('');
  for (const a of supervisao.achados) {
    linhas.push(`- **${a.classe}** — \`${a.agentId}\`: ${a.detalhe}`);
  }
  return linhas.join('\n');
}

/** O ponto de entrada da CLI. */
export function main(argv: string[]): number {
  const argOut = argv.find((a) => a.startsWith('--out='))?.slice('--out='.length);
  const repoRoot = raizDoRepo();
  const home = process.env['HOME'] ?? '';
  const diretorio = derivarDiretorioDeSubagents(repoRoot, home);
  const supervisao = supervisionar(diretorio);
  const relatorio = formatarRelatorio(supervisao);

  if (argOut) {
    writeFileSync(argOut, `${relatorio}\n`);
  }
  process.stdout.write(`${relatorio}\n`);

  if (supervisao.transcripts === null) {
    // Nada medido ≠ tudo bem: o exit diz "não medido", não "verde".
    process.stderr.write(`nenhum transcript de subagent em ${diretorio}\n`);
    return 2;
  }
  return supervisao.achados.length > 0 ? 1 : 0;
}

if (process.argv[1]?.endsWith('supervisao-subagents.ts')) {
  process.exit(main(process.argv.slice(2)));
}
