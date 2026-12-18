// Spec da guarda que recusa subir container de teste no host de produção
// (issue #234). O env é passado como objeto literal de propósito: mutar
// `process.env` vaza entre specs do mesmo worker.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MARCADOR_DE_PRODUCAO, recusarHostDeProducao } from '../host-de-producao.js';

describe('recusarHostDeProducao', () => {
  let diretorio: string;
  let marcador: string;

  beforeEach(() => {
    diretorio = mkdtempSync(join(tmpdir(), 'host-de-producao-'));
    marcador = join(diretorio, 'docker-compose.vps.yml');
  });

  afterEach(() => {
    rmSync(diretorio, { recursive: true, force: true });
  });

  it('usa o marcador que o deploy da VPS usa', () => {
    expect(MARCADOR_DE_PRODUCAO).toBe('/etc/projeto-base/docker-compose.vps.yml');
  });

  it('recusa quando o marcador existe e não há escape', () => {
    writeFileSync(marcador, '');

    expect(() => recusarHostDeProducao({}, marcador)).toThrow(/TESTCONTAINERS_NA_VPS/);
    expect(() => recusarHostDeProducao({}, marcador)).toThrow(
      /docs\/runbooks\/deploy-vps-monitoramento\.md/,
    );
  });

  it('não recusa quando o marcador existe e o escape está ligado', () => {
    writeFileSync(marcador, '');

    expect(() => recusarHostDeProducao({ TESTCONTAINERS_NA_VPS: '1' }, marcador)).not.toThrow();
  });

  it('não recusa quando o marcador não existe', () => {
    expect(() => recusarHostDeProducao({}, marcador)).not.toThrow();
  });

  it('recusa quando o escape tem outro valor', () => {
    writeFileSync(marcador, '');

    expect(() => recusarHostDeProducao({ TESTCONTAINERS_NA_VPS: '0' }, marcador)).toThrow(
      /TESTCONTAINERS_NA_VPS/,
    );
  });
});
