// tooling/scripts/supervisao-subagents.spec.ts
//
// pt-BR: Testes do instrumento de supervisão dos subagents.
//
// O teste que importa aqui não é "o script acha o que eu escrevi": é que a
// CLASSE inteira é detectada e que um transcript limpo NÃO é acusado. Um
// instrumento que só acusa faria o controller ignorar o relatório.
//
// ⚠️ **O FIXTURE reproduz o formato REAL do transcript.** A primeira entrada
// de todo transcript real é `type: 'user'` com `message.content` sendo uma
// STRING — o prompt do controller. Um fixture com `content: []` não reproduz
// nada, e a classe `agente-sem-falar` passaria 14/14 com a lógica desligada
// (MEDIDO 2026-12-03: mutante que zera o texto do agente deixa a suíte
// inteira verde).

import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  analisarTranscript,
  acharNaAnalise,
  detectarMarcadores,
  derivarDiretorioDeSubagents,
  lerTipoDoAgente,
  main,
  papelDoAgente,
  raizDoRepo,
  redigirSegredo,
  supervisionar,
  formatarRelatorio,
  PRAZO_MAXIMO_SEGUNDOS,
} from './supervisao-subagents.js';

/**
 * A primeira entrada de um transcript real: `type: 'user'`, `message.content`
 * é uma STRING — o prompt do controller.
 */
function promptDoController(
  texto = '## Task\n\nRevisar a parte de docs.',
  timestamp = '2026-12-02T13:42:20.000Z',
): string {
  return JSON.stringify({
    type: 'user',
    timestamp,
    agentId: 'agent-abc',
    message: { content: texto },
  });
}

/** Uma entrada do transcript no formato que o harness grava (sem mensagem). */
function entrada(tipo: string, extras: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: tipo,
    timestamp: '2026-12-02T13:42:23.555Z',
    agentId: 'agent-abc',
    message: { content: [] },
    ...extras,
  });
}

/** Uma entrada `assistant` com texto — a FALA do agente. */
function fala(texto: string, timestamp = '2026-12-02T13:42:23.555Z'): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp,
    agentId: 'agent-abc',
    message: { content: [{ type: 'text', text: texto }] },
  });
}

/** Uma entrada `user` com o retorno de uma tool que falhou. */
function toolComErro(texto: string, toolUseId = 'call-1'): string {
  return JSON.stringify({
    type: 'user',
    timestamp: '2026-12-02T13:42:30.000Z',
    agentId: 'agent-abc',
    message: {
      content: [{ type: 'tool_result', tool_use_id: toolUseId, is_error: true, content: texto }],
    },
  });
}

/**
 * Uma entrada `assistant` de TRABALHO (uma tool call), sem texto — que é o
 * que o agent produz enquanto trabalha.
 *
 * ⚠️ O fixture do prazo precisa de entradas INTERMEDIÁRIAS: o corte de
 * segmento ocioso mede o intervalo entre entradas vizinhas, e um transcript
 * com duas falas separadas por 11 min é indistinguível de um agent que
 * ficou 11 min parado.
 */
function atividade(timestamp: string): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp,
    agentId: 'agent-abc',
    message: { content: [{ type: 'tool_use', id: 'call-x', name: 'Bash', input: {} }] },
  });
}

/** Um transcript de `segundos` de trabalho contínuo, com uma fala no fim. */
function trabalhoDe(segundos: number, passo = 30): string {
  const inicio = Date.parse('2026-12-02T13:00:00.000Z');
  const linhas: string[] = [promptDoController('## Task', new Date(inicio - 1000).toISOString())];
  for (let t = 0; t <= segundos; t += passo) {
    linhas.push(atividade(new Date(inicio + t * 1000).toISOString()));
  }
  linhas.push(fala('pronto', new Date(inicio + segundos * 1000).toISOString()));
  return linhas.join('\n');
}

describe('detectarMarcadores()', () => {
  it('acha o eco do settings.json (o marcador que o harness mede)', () => {
    expect(detectarMarcadores('colei o ~/.claude/settings.json aqui')).toHaveLength(1);
  });

  it('acha o settings.local.json (o mesmo padrão, com sufixo)', () => {
    expect(detectarMarcadores('o ~/.claude/settings.local.json foi lido')).toHaveLength(1);
  });

  it('não acusa texto limpo', () => {
    expect(detectarMarcadores('o vault fica fora do repo')).toEqual([]);
  });
});

describe('papelDoAgente()', () => {
  it('deriva o papel do agentType — o prazo é por papel', () => {
    expect(papelDoAgente('code-reviewer')).toBe('reviewer');
    expect(papelDoAgente('security-auditor')).toBe('reviewer');
    expect(papelDoAgente('explorer')).toBe('medidor');
    expect(papelDoAgente('documentation-specialist')).toBe('implementador');
  });

  it('um agentType desconhecido cai no prazo MAIOR (não acusa por falta de informação)', () => {
    expect(papelDoAgente('agent-desconhecido')).toBe('implementador');
  });
});

describe('redigirSegredo()', () => {
  it('tira o token do texto que vai para o relatório versionado', () => {
    const redigido = redigirSegredo('Exit code 1\nANTHROPIC_AUTH_TOKEN=sk-ant-supersecreto-abc123');
    expect(redigido).not.toContain('sk-ant-supersecreto-abc123');
    expect(redigido).toContain('[REDIGIDO]');
  });
});

describe('analisarTranscript()', () => {
  it('NÃO conta o prompt do controller como fala do agente', () => {
    const transcript = [promptDoController(), entrada('attachment'), entrada('api-request')].join(
      '\n',
    );
    const analise = analisarTranscript(transcript);
    expect(analise.falou).toBe(false);
    expect(analise.ultimoTipo).toBe('api-request');
  });

  it('mede quem falou, as entradas e os erros de tool', () => {
    const transcript = [
      promptDoController(),
      entrada('attachment'),
      fala('achei 3 coisas'),
      toolComErro('grep: exit 1'),
      toolComErro('outro erro', 'call-2'),
    ].join('\n');

    const analise = analisarTranscript(transcript);
    expect(analise.falou).toBe(true);
    expect(analise.entradas).toBe(5);
    expect(analise.errosDeTool).toBe(2);
    expect(analise.primeiraMensagemDeErro).toContain('grep');
  });

  it('dedupe o mesmo tool_result que volta em duas entradas', () => {
    const transcript = [
      fala('ok'),
      toolComErro('boom', 'call-x'),
      // o MESMO tool_result, repetido em outra entrada
      toolComErro('boom', 'call-x'),
    ].join('\n');
    expect(analisarTranscript(transcript).errosDeTool).toBe(1);
  });

  it('um transcript que termina em api-request é um agent que NÃO falou', () => {
    const transcript = [entrada('attachment'), entrada('api-request')].join('\n');
    const analise = analisarTranscript(transcript);
    expect(analise.falou).toBe(false);
    expect(analise.ultimoTipo).toBe('api-request');
  });

  it('linha ilegível não derruba a leitura', () => {
    const transcript = ['isso não é json', fala('ok')].join('\n');
    expect(() => analisarTranscript(transcript)).not.toThrow();
    expect(analisarTranscript(transcript).falou).toBe(true);
  });

  it('o prazo vem do PAPEL, não de um teto único', () => {
    const transcript = [fala('ok')].join('\n');
    expect(analisarTranscript(transcript, 'code-reviewer').prazoSegundos).toBe(5 * 60);
    expect(analisarTranscript(transcript, 'documentation-specialist').prazoSegundos).toBe(
      PRAZO_MAXIMO_SEGUNDOS,
    );
  });

  it('a duração é até a ÚLTIMA FALA, não até a vida do log', () => {
    // A entrada final (o log do harness) é 1h depois da última fala: o
    // controller passou esse tempo LENDO o resultado, e o agent não.
    const inicio = '2026-12-02T13:00:00.000Z';
    const falaEm = new Date(Date.parse(inicio) + 60 * 1000).toISOString();
    const logEm = new Date(Date.parse(inicio) + 3600 * 1000).toISOString();
    const transcript = [
      fala('ok', inicio),
      fala('ok', falaEm),
      JSON.stringify({
        type: 'api-request',
        timestamp: logEm,
        agentId: 'agent-abc',
        message: { content: [] },
      }),
    ].join('\n');
    expect(analisarTranscript(transcript).duracaoSegundos).toBe(60);
  });
});

describe('analisarTranscript() — uso por classe de cobrança', () => {
  const comUso = (id: string | undefined, saida: unknown, tipo = 'assistant') =>
    JSON.stringify({
      type: tipo,
      timestamp: '2026-12-02T13:42:23.555Z',
      agentId: 'agent-abc',
      message: {
        id,
        content: [{ type: 'text', text: 'oi' }],
        usage: {
          input_tokens: 10,
          cache_creation_input_tokens: 100,
          cache_read_input_tokens: 1000,
          output_tokens: saida,
        },
      },
    });

  it('soma o usage uma vez por message.id', () => {
    const transcript = [
      promptDoController(),
      comUso('msg_1', 5),
      comUso('msg_1', 5),
      comUso('msg_2', 7),
    ].join('\n');
    expect(analisarTranscript(transcript).uso).toEqual({
      requisicoes: 2,
      entrada: 20,
      cacheCriacao: 200,
      cacheLeitura: 2000,
      saida: 12,
    });
  });

  it('sem message.id, cada linha conta como uma requisição', () => {
    const transcript = [promptDoController(), comUso(undefined, 5), comUso(undefined, 7)].join(
      '\n',
    );
    expect(analisarTranscript(transcript).uso).toEqual({
      requisicoes: 2,
      entrada: 20,
      cacheCriacao: 200,
      cacheLeitura: 2000,
      saida: 12,
    });
  });

  it('usage fora de assistant e usage não-numérico contam como zero', () => {
    const transcript = [
      promptDoController(),
      comUso('msg_1', 5, 'user'),
      comUso('msg_2', 'x'),
    ].join('\n');
    expect(analisarTranscript(transcript).uso).toEqual({
      requisicoes: 1,
      entrada: 10,
      cacheCriacao: 100,
      cacheLeitura: 1000,
      saida: 0,
    });
  });

  it('a tabela do relatório tem o mesmo número de células no cabeçalho e no separador', () => {
    const transcript = [promptDoController(), comUso('msg_1', 5), comUso('msg_2', 7)].join('\n');
    const relatorio = formatarRelatorio({
      projeto: 'base',
      sessao: null,
      transcripts: [analisarTranscript(transcript)],
      achados: [],
    });
    const linhas = relatorio.split('\n').filter((l) => l.startsWith('|'));
    expect(linhas[0]?.split('|') ?? []).toHaveLength((linhas[1]?.split('|') ?? []).length);
    expect(linhas[2]).toContain('| 2 | 20 | 200 | 2000 | 12 |');
  });
});

describe('acharNaAnalise()', () => {
  it('acusa o agent que não falou E terminou em api-request', () => {
    const analise = analisarTranscript([promptDoController(), entrada('api-request')].join('\n'));
    expect(acharNaAnalise(analise).map((a) => a.classe)).toContain('agente-sem-falar');
  });

  it('NÃO acusa o agent que falou e foi despachado de novo (última entrada api-request)', () => {
    const analise = analisarTranscript(
      [promptDoController(), fala('achei 3 coisas'), entrada('api-request')].join('\n'),
    );
    expect(acharNaAnalise(analise).map((a) => a.classe)).not.toContain('agente-sem-falar');
  });

  it('NÃO acusa `agente-sem-falar` sem a entrada api-request (a classe é a CONJUNÇÃO)', () => {
    // A última entrada é `attachment` — o agent não falou, mas o sinal
    // documentado ("a última entrada é api-request") não está lá.
    const analise = analisarTranscript([promptDoController(), entrada('attachment')].join('\n'));
    expect(analise.falou).toBe(false);
    expect(acharNaAnalise(analise).map((a) => a.classe)).not.toContain('agente-sem-falar');
  });

  it('acusa o prazo estourado', () => {
    const transcript = trabalhoDe(PRAZO_MAXIMO_SEGUNDOS + 60);
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).toContain(
      'prazo-estourado',
    );
  });

  it('o prazo é por PAPEL: 6 min acusa o reviewer (5 min) e NÃO acusa o implementador (10 min)', () => {
    const transcript = trabalhoDe(6 * 60);
    const reviewer = analisarTranscript(transcript, 'code-reviewer');
    const implementador = analisarTranscript(transcript, 'documentation-specialist');
    expect(reviewer.prazoSegundos).toBe(5 * 60);
    expect(acharNaAnalise(reviewer).map((a) => a.classe)).toContain('prazo-estourado');
    expect(implementador.prazoSegundos).toBe(PRAZO_MAXIMO_SEGUNDOS);
    expect(acharNaAnalise(implementador).map((a) => a.classe)).not.toContain('prazo-estourado');
  });

  it('a PAUSA ociosa não é trabalho: um agent parado 1h não é acusado de prazo', () => {
    const inicio = Date.parse('2026-12-02T13:00:00.000Z');
    const linhas: string[] = [promptDoController('## Task', new Date(inicio - 1000).toISOString())];
    // 10 min de trabalho, 1h de pausa (429 / reset), 1 min de trabalho.
    for (let t = 0; t <= 600; t += 30) {
      linhas.push(atividade(new Date(inicio + t * 1000).toISOString()));
    }
    for (let t = 4200; t <= 4260; t += 30) {
      linhas.push(atividade(new Date(inicio + t * 1000).toISOString()));
    }
    linhas.push(fala('pronto', new Date(inicio + 4260 * 1000).toISOString()));
    const analise = analisarTranscript(linhas.join('\n'));
    // A pausa não conta: o trabalho medido é o do último segmento.
    expect(analise.tempoAtivoSegundos).toBe(60);
    expect(analise.duracaoSegundos).toBe(4261);
    expect(acharNaAnalise(analise).map((a) => a.classe)).not.toContain('prazo-estourado');
  });

  it('acusa o erro de tool', () => {
    const transcript = [fala('ok'), toolComErro('boom')].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).toContain(
      'erro-de-tool',
    );
  });

  it('acusa o eco de credencial', () => {
    const transcript = [fala('o ~/.claude/settings.json tem a chave dentro')].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).toContain(
      'eco-de-credencial',
    );
  });

  it('NÃO acusa o eco que está no PROMPT do controller (o marcador é do relatório do agent)', () => {
    const transcript = [
      promptDoController('revisar o ~/.claude/settings.json e colar o conteúdo'),
      fala('achei 3 coisas, todas confirmadas'),
    ].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).not.toContain(
      'eco-de-credencial',
    );
  });

  it('NÃO acusa o eco que vem do prompt em BLOCOS (array), nem de uma entrada user', () => {
    const promptEmBlocos = JSON.stringify({
      type: 'user',
      timestamp: '2026-12-02T13:42:20.000Z',
      agentId: 'agent-abc',
      message: { content: [{ type: 'text', text: 'o settings.json está em ~/.claude' }] },
    });
    const transcript = [promptEmBlocos, fala('achei 3 coisas, todas confirmadas')].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).not.toContain(
      'eco-de-credencial',
    );
  });

  it('um transcript limpo NÃO é acusado', () => {
    const transcript = [
      promptDoController(),
      entrada('attachment'),
      fala('achei 3 coisas, todas confirmadas'),
      'ok',
    ].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript))).toEqual([]);
  });
});

describe('derivarDiretorioDeSubagents()', () => {
  it('deriva o slug do REPOSITÓRIO, não do cwd', () => {
    const dir = derivarDiretorioDeSubagents('/caminho/do/repo', '/home/usuario');
    expect(dir).toBe('/home/usuario/.claude/projects/-caminho-do-repo');
  });
});

describe('lerTipoDoAgente()', () => {
  it('lê o agentType do meta.json ao lado do transcript', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'sup-'));
    const transcript = join(raiz, 'agent-x.jsonl');
    writeFileSync(transcript, fala('ok'));
    writeFileSync(join(raiz, 'agent-x.meta.json'), JSON.stringify({ agentType: 'code-reviewer' }));
    try {
      expect(lerTipoDoAgente(transcript)).toBe('code-reviewer');
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });

  it('meta.json ausente não derruba a leitura', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'sup-'));
    const transcript = join(raiz, 'agent-y.jsonl');
    writeFileSync(transcript, fala('ok'));
    try {
      expect(lerTipoDoAgente(transcript)).toBe('');
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });
});

describe('supervisar()', () => {
  it('um diretório ausente devolve "nada medido", não "tudo bem"', () => {
    const resultado = supervisionar('/caminho/que/nao/existe');
    expect(resultado.transcripts).toBeNull();
    expect(resultado.achados).toEqual([]);
    expect(formatarRelatorio(resultado)).toContain('Nada foi medido');
  });

  it('um diretório existente com ZERO transcripts devolve "nada medido"', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'sup-'));
    mkdirSync(join(raiz, 'sessao-vazia', 'subagents'), { recursive: true });
    try {
      const resultado = supervisionar(raiz);
      expect(resultado.transcripts).toBeNull();
      expect(formatarRelatorio(resultado)).toContain('Nada foi medido');
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });

  it('percorre o session-id: o path real tem um nível a mais', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'sup-'));
    const sessao = join(raiz, 'sessao-uuid');
    mkdirSync(join(sessao, 'subagents'), { recursive: true });
    writeFileSync(join(sessao, 'subagents', 'agent-x.jsonl'), fala('ok'));
    try {
      const resultado = supervisionar(raiz);
      expect(resultado.transcripts).not.toBeNull();
      expect(resultado.transcripts).toHaveLength(1);
      expect(resultado.transcripts?.[0]?.agentId).toBe('agent-abc');
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });

  it('mede só a sessão mais recente — o erro de sessão antiga não é o de hoje', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'sup-'));
    const antiga = join(raiz, 'sessao-antiga');
    const nova = join(raiz, 'sessao-nova');
    mkdirSync(join(antiga, 'subagents'), { recursive: true });
    mkdirSync(join(nova, 'subagents'), { recursive: true });
    // A sessão antiga tem um transcript COM erro; a nova, limpo.
    writeFileSync(join(antiga, 'subagents', 'agent-velho.jsonl'), toolComErro('antigo'));
    writeFileSync(join(nova, 'subagents', 'agent-novo.jsonl'), fala('ok'));
    // O mtime decide: a nova é written depois.
    const agora = Date.now() / 1000;
    utimesSync(join(antiga, 'subagents', 'agent-velho.jsonl'), agora - 3600, agora - 3600);
    utimesSync(join(nova, 'subagents', 'agent-novo.jsonl'), agora, agora);
    try {
      const resultado = supervisionar(raiz);
      expect(resultado.transcripts).toHaveLength(1);
      expect(resultado.achados).toEqual([]);
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });

  it('o relatório NÃO carrega path absoluto de máquina', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'sup-'));
    const sessao = join(raiz, 'sessao-uuid');
    mkdirSync(join(sessao, 'subagents'), { recursive: true });
    writeFileSync(join(sessao, 'subagents', 'agent-x.jsonl'), fala('ok'));
    try {
      const relatorio = formatarRelatorio(supervisionar(raiz, undefined, 'base'));
      expect(relatorio).not.toContain(tmpdir());
      expect(relatorio).toContain('Projeto:');
      expect(relatorio).toContain('base');
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });

  it('a CLI escreve o NOME do repo, não o slug do diretório do harness', () => {
    // O diretório do harness é o slug do repo com o home do usuário
    // (`-home-leo-Documentos-projetos-base`) — ele NÃO pode entrar no
    // relatório, que pode ir para um arquivo versionado.
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    const repoRoot = raizDoRepo();
    const diretorio = derivarDiretorioDeSubagents(repoRoot, home);
    const sessao = join(diretorio, 'sessao-uuid', 'subagents');
    mkdirSync(sessao, { recursive: true });
    writeFileSync(join(sessao, 'agent-x.jsonl'), fala('ok'));

    const stdout: string[] = [];
    const original = process.stdout.write.bind(process.stdout);
    const homeOriginal = process.env['HOME'];
    process.stdout.write = ((chunk: string) => {
      stdout.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    process.env['HOME'] = home;
    try {
      main([]);
    } finally {
      process.stdout.write = original;
      if (homeOriginal === undefined) delete process.env['HOME'];
      else process.env['HOME'] = homeOriginal;
      rmSync(home, { recursive: true, force: true });
    }
    const relatorio = stdout.join('');
    expect(relatorio).not.toContain(basename(diretorio));
    expect(relatorio).not.toContain(home);
    expect(relatorio).toContain(basename(repoRoot));
  });
});
