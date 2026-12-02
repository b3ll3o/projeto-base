// tooling/scripts/supervisao-subagents.spec.ts
//
// pt-BR: Testes do instrumento de supervisão dos subagents.
//
// A classe que este instrumento mede nasce de um fato MEDIDO em 2026-12-02
// (PR #206): 4 subagents em paralelo → 2 sem falar, 8 erros de tool, 2
// relatórios neutralizados pelo harness por ecoarem o `settings.json`.
//
// O teste que importa aqui não é "o script acha o que eu escrevi": é que a
// CLASSE inteira é detectada e que um transcript limpo NÃO é acusado. Um
// instrumento que só acusa faria o controller ignorar o relatório.

import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  analisarTranscript,
  acharNaAnalise,
  detectarMarcadores,
  derivarDiretorioDeSubagents,
  supervisionar,
  formatarRelatorio,
  PRAZO_MAXIMO_SEGUNDOS,
} from './supervisao-subagents.js';

/** Uma entrada do transcript no formato que o harness grava. */
function entrada(tipo: string, extras: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: tipo,
    timestamp: '2026-12-02T13:42:23.555Z',
    agentId: 'agent-abc',
    message: { content: [] },
    ...extras,
  });
}

/** Uma entrada `assistant` com texto. */
function fala(texto: string, timestamp = '2026-12-02T13:42:23.555Z'): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp,
    agentId: 'agent-abc',
    message: { content: [{ type: 'text', text: texto }] },
  });
}

/** Uma entrada `user` com o retorno de uma tool que falhou. */
function toolComErro(texto: string): string {
  return JSON.stringify({
    type: 'user',
    timestamp: '2026-12-02T13:42:30.000Z',
    agentId: 'agent-abc',
    message: {
      content: [{ type: 'tool_result', is_error: true, content: texto }],
    },
  });
}

describe('detectarMarcadores()', () => {
  it('acha o eco do settings.json com credencial dentro', () => {
    const texto = 'O arquivo tem {"env": { "ANTHROPIC_AUTH_TOKEN": "sk-..." } }';
    expect(detectarMarcadores(texto)).toContain('ANTHROPIC_AUTH_TOKEN');
    expect(detectarMarcadores(texto)).toContain('"env": {');
  });

  it('não acusa texto limpo', () => {
    expect(detectarMarcadores('o vault fica fora do repo')).toEqual([]);
  });
});

describe('analisarTranscript()', () => {
  it('mede quem falou, as entradas e os erros de tool', () => {
    const transcript = [
      entrada('attachment'),
      fala('achei 3 coisas'),
      toolComErro('grep: exit 1'),
      toolComErro('outro erro'),
    ].join('\n');

    const analise = analisarTranscript(transcript);
    expect(analise.falou).toBe(true);
    expect(analise.entradas).toBe(4);
    expect(analise.errosDeTool).toBe(2);
    expect(analise.primeiraMensagemDeErro).toContain('grep');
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
});

describe('acharNaAnalise()', () => {
  it('acusa o agent que não falou', () => {
    const analise = analisarTranscript([entrada('attachment'), entrada('api-request')].join('\n'));
    expect(acharNaAnalise(analise).map((a) => a.classe)).toContain('agente-sem-falar');
  });

  it('acusa o prazo estourado', () => {
    const inicio = '2026-12-02T13:00:00.000Z';
    const fim = new Date(Date.parse(inicio) + (PRAZO_MAXIMO_SEGUNDOS + 60) * 1000).toISOString();
    const transcript = [fala('ok', inicio), fala('ok', fim)].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).toContain(
      'prazo-estourado',
    );
  });

  it('acusa o erro de tool', () => {
    const transcript = [fala('ok'), toolComErro('boom')].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).toContain(
      'erro-de-tool',
    );
  });

  it('acusa o eco de credencial', () => {
    const transcript = [fala('o settings.json tem {"env": { "ANTHROPIC_AUTH_TOKEN": "x" } }')].join(
      '\n',
    );
    expect(acharNaAnalise(analisarTranscript(transcript)).map((a) => a.classe)).toContain(
      'eco-de-credencial',
    );
  });

  it('um transcript limpo NÃO é acusado', () => {
    const transcript = [
      entrada('attachment'),
      fala('achei 3 coisas, todas confirmadas'),
      'ok',
    ].join('\n');
    expect(acharNaAnalise(analisarTranscript(transcript))).toEqual([]);
  });
});

describe('derivarDiretorioDeSubagents()', () => {
  it('deriva o slug do REPOSITÓRIO, não do cwd', () => {
    const dir = derivarDiretorioDeSubagents('/home/leo/projetos/base', '/home/leo');
    expect(dir).toBe('/home/leo/.claude/projects/-home-leo-projetos-base');
  });
});

describe('supervisar()', () => {
  it('um diretório ausente devolve "nada medido", não "tudo bem"', () => {
    const resultado = supervisionar('/caminho/que/nao/existe');
    expect(resultado.transcripts).toBeNull();
    expect(resultado.achados).toEqual([]);
    expect(formatarRelatorio(resultado)).toContain('Nada foi medido');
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
});
