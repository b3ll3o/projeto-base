// apps/web/components/membros-da-empresa.spec.tsx
//
// O que a pessoa que usa a tela consegue fazer: ver os membros em card,
// pesquisar por nome e por perfil, e rolar para revelar mais.
//
// ⚠️ O `IntersectionObserver` NÃO existe no jsdom: sem o dublê abaixo, o
// efeito do componente lançaria no PRIMEIRO render e nenhum teste rodaria.
// O dublê guarda o callback para o teste decidir QUANDO a sentinela entra na
// tela — é o que permite afirmar que rolar revela mais um lote, e não só que
// "o observer foi criado".

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MembrosDaEmpresa, type MembroDoCard } from './membros-da-empresa';

let aoCruzar: ((entradas: { isIntersecting: boolean }[]) => void) | null = null;

beforeEach(() => {
  aoCruzar = null;
  class ObservadorDuble {
    constructor(callback: (entradas: { isIntersecting: boolean }[]) => void) {
      aoCruzar = callback;
    }
    observe(): void {}
    disconnect(): void {}
  }
  vi.stubGlobal('IntersectionObserver', ObservadorDuble);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function membro(indice: number, over: Partial<MembroDoCard> = {}): MembroDoCard {
  return {
    id: `u${indice}`,
    nome: `Pessoa ${indice}`,
    email: `pessoa${indice}@exemplo.dev`,
    role: 'member',
    perfil: 'operador',
    vinculo: 'papel: membro · perfil: operador',
    ...over,
  };
}

function lista(quantos: number): MembroDoCard[] {
  return Array.from({ length: quantos }, (_, i) => membro(i + 1));
}

describe('MembrosDaEmpresa', () => {
  it('mostra os membros em card, com e-mail e vínculo', () => {
    render(
      <MembrosDaEmpresa nomeDaEmpresa="Acme" membros={[membro(1, { nome: 'Dona Da Empresa' })]} />,
    );

    expect(screen.getByText('Dona Da Empresa')).toBeInTheDocument();
    expect(screen.getByText('pessoa1@exemplo.dev')).toBeInTheDocument();
    expect(screen.getByText('papel: membro · perfil: operador')).toBeInTheDocument();
  });

  it('revela um lote por vez e cresce quando a sentinela cruza a tela', () => {
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={lista(30)} />);

    expect(screen.getByText('Pessoa 1')).toBeInTheDocument();
    expect(screen.queryByText('Pessoa 13')).not.toBeInTheDocument();

    act(() => aoCruzar?.([{ isIntersecting: true }]));
    expect(screen.getByText('Pessoa 13')).toBeInTheDocument();
    expect(screen.queryByText('Pessoa 25')).not.toBeInTheDocument();
  });

  it('pesquisa por nome, ignorando acento e caixa', async () => {
    const user = userEvent.setup();
    render(
      <MembrosDaEmpresa
        nomeDaEmpresa="Acme"
        membros={[membro(1, { nome: 'João Conceição' }), membro(2)]}
      />,
    );

    await user.type(screen.getByLabelText('Pesquisar por nome ou perfil'), 'joao');

    expect(screen.getByText('João Conceição')).toBeInTheDocument();
    expect(screen.queryByText('Pessoa 2')).not.toBeInTheDocument();
  });

  it('pesquisa por perfil', async () => {
    const user = userEvent.setup();
    render(
      <MembrosDaEmpresa
        nomeDaEmpresa="Acme"
        membros={[membro(1, { perfil: 'financeiro' }), membro(2, { perfil: 'operador' })]}
      />,
    );

    await user.type(screen.getByLabelText('Pesquisar por nome ou perfil'), 'financeiro');

    expect(screen.getByText('Pessoa 1')).toBeInTheDocument();
    expect(screen.queryByText('Pessoa 2')).not.toBeInTheDocument();
  });

  it('membro sem perfil só é encontrado pelo nome', async () => {
    const user = userEvent.setup();
    render(
      <MembrosDaEmpresa
        nomeDaEmpresa="Acme"
        membros={[membro(1, { perfil: null, vinculo: 'papel: membro · sem perfil' })]}
      />,
    );

    const campo = screen.getByLabelText('Pesquisar por nome ou perfil');
    await user.type(campo, 'perfil');
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum membro encontrado');

    // E pelo NOME ele volta a aparecer — é a metade do título que a asserção
    // de cima não cobria.
    await user.clear(campo);
    await user.type(campo, 'Pessoa');
    expect(screen.getByText('Pessoa 1')).toBeInTheDocument();
  });

  it('diz quantos membros estão à mostra e nomeia a lista pela empresa', () => {
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={lista(30)} />);

    expect(screen.getByText('Mostrando 12 de 30 membros')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Membros de Acme' })).toBeInTheDocument();
  });

  it('limpar a pesquisa volta a mostrar todos', async () => {
    const user = userEvent.setup();
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={[membro(1), membro(2)]} />);
    const campo = screen.getByLabelText('Pesquisar por nome ou perfil');

    await user.type(campo, 'Pessoa 1');
    expect(screen.queryByText('Pessoa 2')).not.toBeInTheDocument();

    await user.clear(campo);
    expect(screen.getByText('Pessoa 2')).toBeInTheDocument();
  });

  it('a pesquisa volta ao primeiro lote', async () => {
    const user = userEvent.setup();
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={lista(30)} />);

    act(() => aoCruzar?.([{ isIntersecting: true }]));
    expect(screen.getByText('Pessoa 13')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Pesquisar por nome ou perfil'), 'Pessoa');
    expect(screen.queryByText('Pessoa 13')).not.toBeInTheDocument();
  });
});
