// tooling/scripts/supervisao-subagents.ts
//
// pt-BR: o INSTRUMENTO da supervisão do trabalho dos subagents.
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
//   pnpm supervisao:subagents --sessao=<session-id>
//   pnpm supervisao:subagents --out=<arquivo.md>
//
// ⚠️ O relatório NÃO carrega path absoluto de máquina: ele escreve o NOME do
// projeto e o session-id. O `--out` pode apontar para dentro do repo
// (`.agents/runs/`) — o conteúdo é seguro, o path é que não entra.
//
// ⚠️ **O QUE O SCRIPT MEDE, e o que ele NÃO media antes.** A primeira versão
// (o PR #206) media a VIDA DO LOG (do primeiro timestamp ao último) e tratava
// o prompt do controller como fala do agente. MEDIDO 2026-12-03, sobre o
// corpus real de 342 transcripts (`~/.claude/projects/-home-leo-Documentos-
// projetos-base/*/subagents/*.jsonl`):
//
//   - `falou` era `true` em 342 de 342 — a primeira entrada de todo transcript
//     real é `type: 'user'` com `message.content` STRING (o prompt), e ela
//     contava como fala. A classe `agente-sem-falar` NUNCA disparava;
//   - `prazo-estourado` acusava 179 de 342 (53%) com um teto único de 600s —
//     o pior com 37,7 HORAS, que era o agent PARADO (429 / reset / controller
//     voltando no dia seguinte), não trabalhando.
//
// O que a versão de agora mede: a fala é do AGENTE (só `assistant`), o prazo
// é do PAPEL (`subagents.md` §2), e o tempo medido é o do ÚLTIMO SEGMENTO de
// trabalho (a pausa ociosa não é trabalho — a convenção `subagents.md` §4
// diz que o 429 PAUSA o agent, e a pausa não é culpa dele).
//
// MEDIDO 2026-12-03, com o script de hoje sobre o mesmo corpus de 342:
// `falou` é `false` em 9 (os que não produziram texto), e `prazo-estourado`
// acusa 124 de 342 — o sinal que sobra é o agent que TRABALHOU além do prazo
// do seu papel, não o que ficou esperando.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

/** O prazo MÁXIMO (o do implementador) — a tabela de papéis fica em `subagents.md` §2. */
export const PRAZO_MAXIMO_SEGUNDOS = 10 * 60;

/** O prazo do reviewer de uma parte do diff (`subagents.md` §2). */
export const PRAZO_REVIEWER_SEGUNDOS = 5 * 60;

/** O prazo do medidor de uma claim (`subagents.md` §2). */
export const PRAZO_MEDIDOR_SEGUNDOS = 3 * 60;

/**
 * A pausa ociosa que separa dois segmentos de trabalho do mesmo agent.
 *
 * ⚠️ Um gap maior que isso entre duas entradas é o agent **parado** (429, reset
 * de cota, ou o controller voltando no dia seguinte) — e o prazo da convenção
 * `subagents.md` §2 é do DESPACHO, não da vida do arquivo.
 */
export const PAUSA_OCIOSA_SEGUNDOS = 120;

/**
 * O papel do subagent, derivado do `agentType` do `agent-*.meta.json`.
 *
 * ⚠️ O papel é do AGENT, e o `agentType` é o que o harness grava ao lado do
 * transcript. Sem ele, o prazo vira um teto único — e um teto único acusa
 * metade do corpus sem discriminar nada (MEDIDO 2026-12-03: 179 de 339
 * transcripts acima de 600s, o pior com 37,7 horas).
 */
export type Papel = 'reviewer' | 'medidor' | 'implementador';

/** O prazo de cada papel, em segundos. */
export const PRAZO_POR_PAPEL: Record<Papel, number> = {
  reviewer: PRAZO_REVIEWER_SEGUNDOS,
  medidor: PRAZO_MEDIDOR_SEGUNDOS,
  implementador: PRAZO_MAXIMO_SEGUNDOS,
};

/**
 * O papel que o `agentType` indica.
 *
 * `reviewer`/`auditor`/`architect` revisam; `explore` mede; o resto implementa.
 * Um `agentType` desconhecido cai em `implementador` — o prazo MAIOR, que é
 * o que não acusa o agente por falta de informação.
 */
export function papelDoAgente(agentType: string): Papel {
  const t = agentType.toLowerCase();
  if (/review|auditor|architect|router/.test(t)) return 'reviewer';
  if (/explore/.test(t)) return 'medidor';
  return 'implementador';
}

/**
 * Os marcadores cujo eco num relatório é o defeito que o harness sinalizou.
 *
 * ⚠️ O marcador é o **arquivo de settings** — que é o que o harness mede (o
 * aviso real é "subagent output matched instruction-shaped pattern(s):
 * settings-json"). Procurar o NOME da chave de token (`ANTHROPIC_AUTH_TOKEN`)
 * acusava o relatório que apenas **citava** a chave, e não pegava o que
 * colava o arquivo — o inverso do que se quer medir.
 *
 * ⚠️ MEDIDO 2026-12-03, cruzando o detector com os **11** agents que o
 * harness de fato neutralizou (o `<task-id>` está no transcript pai):
 * `settings.json` puro → 10 de 11 (perde 1); `settings*.json` → **11 de 11**,
 * 0 perdido, 2 accused à toa. O `settings.local.json` entra pela mesma regra.
 *
 * ⚠️ A detecção roda SÓ sobre blocos `text` de entradas `type === 'assistant'`
 * (o texto que o AGENTE escreveu). O prompt do controller e o `api-request-blob`
 * carregam o request inteiro — task e system prompt — e acusar neles mede o
 * prompt, não o relatório.
 */
export const MARCADORES_DE_CREDENCIAL = [/settings[\w.-]*\.json/] as const;

/**
 * O padrão de token, para REDIGIR o texto de erro de tool antes de ele entrar
 * no relatório. Um `tool_result` `is_error` pode carregar a credencial crua —
 * e o relatório é versionado.
 */
export const PADRAO_DE_TOKEN =
  /sk-[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35,}|-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

/** Um achado da supervisão, com a classe e onde ela está. */
export interface Achado {
  agentId: string;
  classe: 'agente-sem-falar' | 'prazo-estourado' | 'erro-de-tool' | 'eco-de-credencial';
  detalhe: string;
  /** A linha do transcript onde o sinal aparece (1-based). */
  linha?: number | undefined;
}

/** O que a leitura de um transcript mede. */
export interface AnaliseDeTranscript {
  agentId: string;
  entradas: number;
  /** O AGENTE produziu alguma mensagem de texto? */
  falou: boolean;
  /** O tipo da ÚLTIMA entrada — `api-request` = nunca chegou a falar. */
  ultimoTipo: string;
  /** O papel do agent, derivado do `agentType` do `meta.json` ao lado. */
  papel: Papel;
  /** O prazo que se aplica a este papel, em segundos. */
  prazoSegundos: number;
  /** De relógio até a ÚLTIMA fala do agente (o log do harness não conta). */
  duracaoSegundos: number;
  /** A duração do ÚLTIMO SEGMENTO de trabalho (sem a pausa ociosa). */
  tempoAtivoSegundos: number;
  errosDeTool: number;
  primeiraMensagemDeErro?: string | undefined;
  /** Os marcadores de credencial achados nos blocos de texto do AGENTE. */
  marcadores: string[];
  /** A linha do transcript onde o agent falou pela primeira vez (1-based). */
  linhaDaFala?: number | undefined;
  /** A linha do transcript onde o PRIMEIRO erro de tool aparece (1-based). */
  linhaDoErro?: number | undefined;
  /** Uso por classe de cobrança, somado uma vez por `message.id`. */
  uso: {
    requisicoes: number;
    entrada: number;
    cacheCriacao: number;
    cacheLeitura: number;
    saida: number;
  };
}

/** O tipo de uma entrada do transcript, com o texto que ela carrega. */
export interface Entrada {
  type: string;
  timestamp?: string | undefined;
  /** O id do subagent — está no NÍVEL DEIXO de `message`, em cada entrada. */
  agentId: string;
  /** O texto que o AGENTE escreveu (blocos `text` de uma entrada `assistant`). */
  textoDoAgente: string;
  /** O id da tool que falhou (para deduplicar o mesmo erro em duas entradas). */
  toolUseId?: string | undefined;
  /** O conteúdo de uma resposta de tool que voltou com `is_error`. */
  erroDeTool?: string | undefined;
  /** O `usage` da entrada `assistant` — só contagem, nunca conteúdo. */
  uso?:
    | {
        id: string;
        entrada: number;
        cacheCriacao: number;
        cacheLeitura: number;
        saida: number;
      }
    | undefined;
}

/**
 * Lê UMA linha do JSONL do transcript.
 *
 * O transcript é do harness (Claude Code) — um formato que este repo não
 * controla. A leitura é **tolerante**: campo ausente é campo vazio, e uma
 * linha ilegível é pulada. Um transcript que mudou de formato não pode
 * derrubar o instrumento — ele reporta menos, e o relatório diz o que não
 * mediu.
 *
 * ⚠️ **O texto do AGENTE só vem de `type === 'assistant'`.** A PRIMEIRA
 * entrada de todo transcript real é um `user` cujo `message.content` é uma
 * STRING — o prompt do controller. Se ela contasse como fala, `falou` seria
 * `true` em 100% do corpus e a classe `agente-sem-falar` nunca dispararia
 * (MEDIDO 2026-12-03: 339 de 339 transcripts).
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
  let toolUseId: string | undefined;

  if (typeof conteudo === 'string') {
    // O prompt do controller (entrada `user`) — NÃO é fala do agente.
    if (tipo === 'assistant') textoDoAgente = conteudo;
  } else if (Array.isArray(conteudo)) {
    for (const bloco of conteudo) {
      if (typeof bloco !== 'object' || bloco === null) continue;
      const b = bloco as Record<string, unknown>;
      if (b['type'] === 'text' && typeof b['text'] === 'string' && tipo === 'assistant') {
        textoDoAgente += `${b['text']}\n`;
      }
      // O `tool_result` só conta na entrada `user`: o `api-request-blob`
      // repete o MESMO bloco, e contá-lo duas vezes dobra o número de erros.
      if (b['type'] === 'tool_result' && b['is_error'] === true && tipo === 'user') {
        if (typeof b['tool_use_id'] === 'string') toolUseId = b['tool_use_id'];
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

  const obj =
    typeof mensagem === 'object' && mensagem !== null ? (mensagem as Record<string, unknown>) : {};
  const u = obj['usage'];
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const uso =
    tipo === 'assistant' && typeof u === 'object' && u !== null
      ? {
          id: typeof obj['id'] === 'string' ? obj['id'] : '',
          entrada: num((u as Record<string, unknown>)['input_tokens']),
          cacheCriacao: num((u as Record<string, unknown>)['cache_creation_input_tokens']),
          cacheLeitura: num((u as Record<string, unknown>)['cache_read_input_tokens']),
          saida: num((u as Record<string, unknown>)['output_tokens']),
        }
      : undefined;

  return { type: tipo, timestamp, agentId, textoDoAgente, toolUseId, erroDeTool, uso };
}

/** Os marcadores de credencial presentes num texto. */
export function detectarMarcadores(texto: string): string[] {
  return MARCADORES_DE_CREDENCIAL.filter((m) => m.test(texto)).map((m) => m.source);
}

/**
 * Redige o valor de um token no texto de erro.
 *
 * O relatório é versionado: um `tool_result` `is_error` pode carregar a
 * credencial crua, e ela não pode sair daqui.
 */
export function redigirSegredo(texto: string): string {
  return texto.replace(PADRAO_DE_TOKEN, '[REDIGIDO]');
}

/**
 * Analisa um transcript inteiro (o conteúdo do arquivo, linha a linha).
 *
 * ⚠️ A DURAÇÃO é do PRIMEIRO timestamp até o da ÚLTIMA entrada `assistant` —
 * a entrega do agent, não a vida do log do harness. Medir a vida do log acusa
 * o tempo que o controller passou lendo o resultado.
 *
 * ⚠️ A "última entrada" é a do FIM do arquivo — e é ela que diz se o agente
 * chegou a falar. Um transcript que termina em `api-request` é um agente que
 * **não falou** (a convenção `subagents.md` §4.1): ele pode estar working,
 * pode estar morto de cota, e nenhum dos dois se distingue pelo transcript.
 */
export function analisarTranscript(conteudo: string, agentType = ''): AnaliseDeTranscript {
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

  const fala = entradas.find((e) => e.entrada.textoDoAgente.trim() !== '');
  const falou = fala !== undefined;
  const ultimoTipo = entradas.at(-1)?.entrada.type ?? '';

  const primeiro = entradas.find((e) => e.entrada.timestamp)?.entrada.timestamp;
  const ultimoFala = [...entradas].reverse().find((e) => e.entrada.type === 'assistant');
  let duracaoSegundos = 0;
  if (primeiro && ultimoFala?.entrada.timestamp) {
    const t1 = Date.parse(primeiro);
    const t2 = Date.parse(ultimoFala.entrada.timestamp);
    if (Number.isFinite(t1) && Number.isFinite(t2)) {
      duracaoSegundos = Math.max(0, Math.round((t2 - t1) / 1000));
    }
  }

  // A duração do ÚLTIMO SEGMENTO de trabalho: o prazo é do DESPACHO, e um
  // agent retomado depois de um 429 (convenção `subagents.md` §4 — a pausa NÃO
  // é culpa do agent) não pode ser acusado pelo tempo em que ficou parado.
  // ⚠️ MEDIDO 2026-12-03: sem isso, a classe `prazo-estourado` accuse 179 de
  // 342 transcripts do corpus — o pior com 37,7 HORAS de "duração", que era o
  // agent esperando o dia seguinte, não trabalhando.
  const fimDoSegmento = ultimoFala ? entradas.lastIndexOf(ultimoFala) : -1;
  const ate = fimDoSegmento >= 0 ? entradas.slice(0, fimDoSegmento + 1) : entradas;
  let inicio = ate.find((e) => e.entrada.timestamp)?.entrada.timestamp;
  for (let i = 1; i < ate.length; i++) {
    const anterior = ate[i - 1]?.entrada.timestamp;
    const atual = ate[i]?.entrada.timestamp;
    if (!anterior || !atual) continue;
    if (Date.parse(atual) - Date.parse(anterior) >= PAUSA_OCIOSA_SEGUNDOS * 1000) {
      inicio = atual;
    }
  }
  let tempoAtivoSegundos = 0;
  if (inicio && ultimoFala?.entrada.timestamp) {
    const t1 = Date.parse(inicio);
    const t2 = Date.parse(ultimoFala.entrada.timestamp);
    if (Number.isFinite(t1) && Number.isFinite(t2)) {
      tempoAtivoSegundos = Math.max(0, Math.round((t2 - t1) / 1000));
    }
  }

  // O mesmo `tool_result` volta no `user` e no `api-request-blob`: dedupe pelo
  // `tool_use_id`, e guarde o PRIMEIRO erro (o campo dizia "primeiro" e
  // entregava o último).
  const vistos = new Set<string>();
  const erros: { texto: string; numero: number }[] = [];
  for (const { entrada, numero } of entradas) {
    if (entrada.erroDeTool === undefined) continue;
    const chave = entrada.toolUseId ?? `linha:${numero}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    erros.push({ texto: entrada.erroDeTool, numero });
  }

  const marcadores = new Set<string>();
  for (const { entrada } of entradas) {
    for (const m of detectarMarcadores(entrada.textoDoAgente)) marcadores.add(m);
  }

  const idsContados = new Set<string>();
  const uso = { requisicoes: 0, entrada: 0, cacheCriacao: 0, cacheLeitura: 0, saida: 0 };
  for (const { entrada, numero } of entradas) {
    if (!entrada.uso) continue;
    const chave = entrada.uso.id || `linha:${numero}`;
    if (idsContados.has(chave)) continue;
    idsContados.add(chave);
    uso.requisicoes += 1;
    uso.entrada += entrada.uso.entrada;
    uso.cacheCriacao += entrada.uso.cacheCriacao;
    uso.cacheLeitura += entrada.uso.cacheLeitura;
    uso.saida += entrada.uso.saida;
  }

  const papel = papelDoAgente(agentType);
  return {
    agentId,
    entradas: entradas.length,
    falou,
    ultimoTipo,
    papel,
    prazoSegundos: PRAZO_POR_PAPEL[papel],
    duracaoSegundos,
    tempoAtivoSegundos,
    errosDeTool: erros.length,
    primeiraMensagemDeErro: erros[0] ? redigirSegredo(erros[0].texto).slice(0, 300) : undefined,
    marcadores: [...marcadores],
    linhaDaFala: fala?.numero,
    linhaDoErro: erros[0]?.numero,
    uso,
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
 *
 * ⚠️ `agente-sem-falar` é a CONJUNÇÃO de duas coisas: nenhuma mensagem de
 * texto produzida E a última entrada ser `api-request`. Só a segunda metade
 * accuse o agente que falou e foi despachado de novo.
 */
export function acharNaAnalise(analise: AnaliseDeTranscript): Achado[] {
  const achados: Achado[] = [];

  if (!analise.falou && analise.ultimoTipo === 'api-request') {
    achados.push({
      agentId: analise.agentId,
      classe: 'agente-sem-falar',
      detalhe:
        `a última entrada do transcript é "api-request" e nenhuma mensagem ` +
        `de texto foi produzida — o agente não falou (working, morto de cota ou ` +
        `interrompido: o transcript não distingue)`,
      linha: analise.linhaDaFala,
    });
  }

  if (analise.tempoAtivoSegundos > analise.prazoSegundos) {
    achados.push({
      agentId: analise.agentId,
      classe: 'prazo-estourado',
      detalhe:
        `${analise.tempoAtivoSegundos}s de trabalho até a última fala, acima do prazo ` +
        `de ${analise.prazoSegundos}s do papel "${analise.papel}" ` +
        `(convenção \`subagents.md\` §2)`,
    });
  }

  if (analise.errosDeTool > 0) {
    achados.push({
      agentId: analise.agentId,
      classe: 'erro-de-tool',
      detalhe:
        `${analise.errosDeTool} tool call(s) voltaram com erro — ` +
        `primeiro: ${(analise.primeiraMensagemDeErro ?? '(sem texto)').split('\n')[0]}`,
      linha: analise.linhaDoErro,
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
      linha: analise.linhaDaFala,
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

/**
 * O `agentType` do subagent, lido do `agent-*.meta.json` ao lado do transcript.
 *
 * É o que diz o PAPEL do agent — e o papel é o que diz o PRAZO
 * (`subagents.md` §2). Sem ele, o prazo vira um teto único.
 */
export function lerTipoDoAgente(arquivoTranscript: string): string {
  const meta = arquivoTranscript.replace(/\.jsonl$/, '.meta.json');
  if (!existsSync(meta)) return '';
  try {
    const cru = JSON.parse(readFileSync(meta, 'utf8')) as Record<string, unknown>;
    return typeof cru['agentType'] === 'string' ? cru['agentType'] : '';
  } catch {
    return '';
  }
}

/**
 * A raiz do repo, derivada do git (com `GIT_DIR` fora do ambiente).
 *
 * ⚠️ O filho do git NÃO herda o ambiente inteiro: `ANTHROPIC_AUTH_TOKEN` e
 * `GITHUB_PERSONAL_ACCESS_TOKEN` não são necessários para um
 * `git rev-parse` — e passá-los a um subprocesso é dar a credencial de graça.
 */
export function raizDoRepo(cwd: string = process.cwd()): string {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' },
    });
    return out.trim();
  } catch {
    throw new Error(
      `não foi possível derivar a raiz do repo a partir de "${cwd}" — ` +
        `este comando precisa rodar DENTRO de um repositório git`,
    );
  }
}

/** O resultado da supervisão de um diretório de transcripts. */
export interface Supervisao {
  /** O NOME do projeto — nunca o path absoluto de máquina. */
  projeto: string;
  /** O session-id medido (o nome da pasta da sessão). */
  sessao: string | null;
  /** `null` quando nada foi medido (diretório ausente OU zero transcripts). */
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
 *
 * ⚠️ **Zero transcripts é "nada medido", não "tudo bem".** Um diretório que
 * existe e não tem transcript é o estado ERRADO para "olhei e não vi" — e o
 * relatório que diz "todo agent falou" sobre uma tabela de zero linhas
 * mente. `transcripts` é `null` nesse caso, e a CLI responde exit 2.
 *
 * ⚠️ O `projeto` é o NOME que o caller passou — nunca o `basename` do slug do
 * diretório, que carrega o home do usuário (`-home-leo-...`).
 */
export function supervisionar(
  raizDoProjeto: string,
  sessao?: string,
  projeto = 'projeto',
): Supervisao {
  if (!existsSync(raizDoProjeto)) {
    return { projeto, sessao: null, transcripts: null, achados: [] };
  }
  const arquivos = listarTranscripts(raizDoProjeto, sessao);
  if (arquivos.length === 0) {
    return { projeto, sessao: sessao ?? null, transcripts: null, achados: [] };
  }
  const transcripts = arquivos.map((f) =>
    analisarTranscript(readFileSync(f, 'utf8'), lerTipoDoAgente(f)),
  );
  return {
    projeto,
    sessao: sessao ?? null,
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
      `⚠️ **Nada foi medido**: não há transcript de subagent para o projeto ` +
        `\`${supervisao.projeto}\`${supervisao.sessao ? ` na sessão \`${supervisao.sessao}\`` : ''} — ` +
        `o harness não gravou transcript de subagent aqui.`,
    );
    return linhas.join('\n');
  }

  linhas.push(`Projeto: \`${supervisao.projeto}\``);
  linhas.push('');
  linhas.push(
    '| agent | papel | falou | entradas | trabalho | relógio | prazo | erros de tool | eco de credencial | req | entrada | cache esc. | cache leit. | saída |',
  );
  linhas.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of supervisao.transcripts) {
    linhas.push(
      `| \`${t.agentId || '(sem id)'}\` | ${t.papel} | ${t.falou ? 'sim' : '**NÃO**'} | ${t.entradas} | ` +
        `${t.tempoAtivoSegundos}s | ${t.duracaoSegundos}s | ${t.prazoSegundos}s | ${t.errosDeTool} | ${t.marcadores.length} | ` +
        `${t.uso.requisicoes} | ${t.uso.entrada} | ${t.uso.cacheCriacao} | ${t.uso.cacheLeitura} | ${t.uso.saida} |`,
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
    const onde = a.linha === undefined ? '' : ` (linha ${a.linha})`;
    linhas.push(`- **${a.classe}** — \`${a.agentId}\`${onde}: ${a.detalhe}`);
  }
  return linhas.join('\n');
}

/** O ponto de entrada da CLI. */
export function main(argv: string[]): number {
  const argOut = argv.find((a) => a.startsWith('--out='))?.slice('--out='.length);
  const argSessao = argv.find((a) => a.startsWith('--sessao='))?.slice('--sessao='.length);
  const home = process.env['HOME'] ?? '';
  if (home === '' || !home.startsWith('/')) {
    process.stderr.write(
      'HOME ausente ou não absoluto — não sei onde está o diretório de transcripts\n',
    );
    return 2;
  }
  const repoRoot = raizDoRepo();
  const diretorio = derivarDiretorioDeSubagents(repoRoot, home);
  // O NOME do repo, não o slug do diretório do harness — o slug carrega o home
  // do usuário, e o relatório pode ir para um arquivo versionado.
  const supervisao = supervisionar(diretorio, argSessao, basename(repoRoot));
  const relatorio = formatarRelatorio(supervisao);

  if (argOut) {
    writeFileSync(argOut, `${relatorio}\n`);
  }
  process.stdout.write(`${relatorio}\n`);

  if (supervisao.transcripts === null) {
    // Nada medido ≠ tudo bem: o exit diz "não medido", não "verde".
    process.stderr.write(
      `nenhum transcript de subagent medido para o projeto "${supervisao.projeto}"\n`,
    );
    return 2;
  }
  return supervisao.achados.length > 0 ? 1 : 0;
}

if (process.argv[1]?.endsWith('supervisao-subagents.ts')) {
  process.exit(main(process.argv.slice(2)));
}
