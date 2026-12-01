// apps/web/lib/datas.spec.ts
//
// O DONO da formatação de data do web.
//
// ⚠️ Por que a EXPECTATIVA É UMA LITERAL, e não `toLocaleString()` do próprio
// runtime: um spec que deriva a expectativa do mesmo formatador do código não
// pode acusar NADA — se o fuso saísse, os dois cairiam juntos. As 12:30 UTC
// são 09:30 em São Paulo, e é isso que a tela tem que dizer.
import { describe, it, expect } from 'vitest';
import { quandoDe } from './datas';

describe('quandoDe', () => {
  it('formata em pt-BR com o fuso DECLARADO — e a data CRUA não entra na tela', () => {
    expect(quandoDe('2026-11-02T12:30:00.000Z')).toBe('02/11/2026, 09:30:00');
  });

  it('a data INVÁLIDA vira "—" — e não o literal "Invalid Date"', () => {
    expect(quandoDe('nao-e-data')).toBe('—');
  });
});
