// apps/api/src/modules/auth/domain/registro-de-dispositivo.spec.ts
//
// pt-BR (T9 — email transacional): o serviço de domínio que registra o
// dispositivo e decide se o login é de um dispositivo NOVO.
//
// ⚠️ O QUE ESTE SPEC IMPEDE:
// - um email de "dispositivo novo" a CADA login (o dispositivo conhecido
//   não emite);
// - o user-agent em claro no banco (o que se guarda é o hash);
// - o evento emitido pela camada de application (ED3: quem emite é o
//   domínio).

import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  RegistroDeDispositivo,
  hashDoDispositivo,
  nomeDoDispositivo,
} from './registro-de-dispositivo.js';
import { LoginEmDispositivoNovoEvent } from './events/login-em-dispositivo-novo.event.js';

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0.0.0';

describe('hashDoDispositivo', () => {
  it('é o SHA-256 do user-agent — e o user-agent em claro NÃO é ele', () => {
    const hash = hashDoDispositivo(USER_AGENT);

    expect(hash).toBe(createHash('sha256').update(USER_AGENT).digest('hex'));
    expect(hash).not.toContain('Mozilla');
  });

  it('o mesmo user-agent dá o mesmo hash, e um diferente dá outro', () => {
    expect(hashDoDispositivo(USER_AGENT)).toBe(hashDoDispositivo(USER_AGENT));
    expect(hashDoDispositivo(USER_AGENT)).not.toBe(hashDoDispositivo(`${USER_AGENT} 2`));
  });
});

describe('nomeDoDispositivo', () => {
  it('corta no primeiro `;` e limita o tamanho', () => {
    const nome = nomeDoDispositivo(`${USER_AGENT}; rv:140.0; Chrome/120`);

    expect(nome).toBe('Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0.0.0');
    expect(nome.length).toBeLessThanOrEqual(80);
  });

  it('um user-agent enorme é truncado', () => {
    expect(nomeDoDispositivo('x'.repeat(500)).length).toBeLessThanOrEqual(80);
  });
});

describe('RegistroDeDispositivo', () => {
  it('um dispositivo NOVO emite o evento — com o destinatário e o dispositivo', async () => {
    const registrar = vi.fn(async () => 'novo' as const);
    const registro = new RegistroDeDispositivo({ registrar });

    const evento = await registro.registrarLogin(
      'user-1',
      'alguem@empresa.com',
      'Alguém',
      USER_AGENT,
      new Date('2026-12-03T10:00:00.000Z'),
    );

    expect(evento).toBeInstanceOf(LoginEmDispositivoNovoEvent);
    expect(evento?.email).toBe('alguem@empresa.com');
    expect(evento?.nome).toBe('Alguém');
    expect(evento?.dispositivo).toContain('Chrome');
    // O PORT recebe o HASH — nunca o user-agent.
    expect(registrar).toHaveBeenCalledWith('user-1', hashDoDispositivo(USER_AGENT));
  });

  it('um dispositivo CONHECIDO não emite nada — e o login continua normal', async () => {
    const registro = new RegistroDeDispositivo({
      registrar: vi.fn(async () => 'conhecido' as const),
    });

    const evento = await registro.registrarLogin(
      'user-1',
      'alguem@empresa.com',
      'Alguém',
      USER_AGENT,
      new Date(),
    );

    expect(evento).toBeNull();
  });
});
