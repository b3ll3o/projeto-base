// apps/web/components/membros-da-empresa.spec.tsx
//
// O que a pessoa que usa a tela consegue fazer: ver os membros em card,
// pesquisar por nome, e-mail, papel e perfil, e rolar para revelar mais.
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

  it('o teclado também revela o próximo lote', async () => {
    const user = userEvent.setup();
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={lista(30)} />);

    // A sentinela do scroll não é focalizável: sem um botão, quem navega por
    // teclado nunca alcança o 13º membro.
    await user.click(screen.getByRole('button', { name: 'Mostrar mais' }));
    expect(screen.getByText('Pessoa 13')).toBeInTheDocument();
  });

  it('no fim da lista o botão fica montado e marcado como indisponível', () => {
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={lista(5)} />);

    // Desmontado (ou `disabled`), o foco de quem o acionou cairia no `body`.
    expect(screen.getByRole('button', { name: 'Mostrar mais' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('pesquisar pelo RÓTULO não traz a lista inteira', async () => {
    const user = userEvent.setup();
    render(
      <MembrosDaEmpresa
        nomeDaEmpresa="Acme"
        membros={[
          membro(1, { perfil: 'operador' }),
          membro(2, { perfil: null, vinculo: 'papel: membro · sem perfil' }),
        ]}
      />,
    );

    await user.type(screen.getByLabelText('Pesquisar por nome, e-mail, papel ou perfil'), 'perfil');

    // Nem quem TEM perfil, nem quem não tem: `perfil` é rótulo, não conteúdo.
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum membro encontrado');
  });

  it('pesquisa por nome, ignorando acento e caixa', async () => {
    const user = userEvent.setup();
    render(
      <MembrosDaEmpresa
        nomeDaEmpresa="Acme"
        membros={[membro(1, { nome: 'João Conceição' }), membro(2)]}
      />,
    );

    await user.type(screen.getByLabelText('Pesquisar por nome, e-mail, papel ou perfil'), 'joao');

    expect(screen.getByText('João Conceição')).toBeInTheDocument();
    expect(screen.queryByText('Pessoa 2')).not.toBeInTheDocument();
  });

  it('pesquisa por perfil', async () => {
    const user = userEvent.setup();
    render(
      <MembrosDaEmpresa
        nomeDaEmpresa="Acme"
        membros={[
          // O `vinculo` é o que o card MOSTRA, e é por ele que a pesquisa
          // casa: a fixture precisa dizer o mesmo que o `perfil`.
          membro(1, { perfil: 'financeiro', vinculo: 'papel: membro · perfil: financeiro' }),
          membro(2, { perfil: 'operador' }),
        ]}
      />,
    );

    await user.type(
      screen.getByLabelText('Pesquisar por nome, e-mail, papel ou perfil'),
      'financeiro',
    );

    expect(screen.getByText('Pessoa 1')).toBeInTheDocument();
    expect(screen.queryByText('Pessoa 2')).not.toBeInTheDocument();
  });

  it('membro sem perfil é encontrado por "sem perfil" e pelo nome', async () => {
    const user = userEvent.setup();
    render(
      <MembrosDaEmpresa
        nomeDaEmpresa="Acme"
        membros={[membro(1, { perfil: null, vinculo: 'papel: membro · sem perfil' })]}
      />,
    );

    const campo = screen.getByLabelText('Pesquisar por nome, e-mail, papel ou perfil');
    await user.type(campo, 'sem perfil');
    expect(screen.getByText('Pessoa 1')).toBeInTheDocument();

    // E o perfil de OUTRO membro não o traz: o `perfil` nulo não casa.
    await user.clear(campo);
    await user.type(campo, 'financeiro');
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum membro encontrado');

    // E pelo NOME ele volta a aparecer — a metade que o título promete.
    await user.clear(campo);
    await user.type(campo, 'Pessoa');
    expect(screen.getByText('Pessoa 1')).toBeInTheDocument();
  });

  it('diz quantos membros estão à mostra e nomeia a lista pela empresa', () => {
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={lista(30)} />);

    expect(screen.getByText(/^Mostrando/)).toHaveTextContent('Mostrando 12 de 30 membros');
    expect(screen.getByRole('list', { name: 'Membros de Acme' })).toBeInTheDocument();
  });

  it('o card de cada membro abre a pessoa', () => {
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={[membro(1)]} />);

    const card = screen.getByRole('link', { name: /Pessoa 1/ });
    expect(card).toHaveAttribute('href', '/users/u1');
    // O e-mail é `aria-hidden`: ele não entra no nome acessível do destino.
    expect(card).not.toHaveAccessibleName(/pessoa1@/);
  });

  it('pesquisa pelo e-mail e pelo papel que o card mostra', async () => {
    const user = userEvent.setup();
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={[membro(1), membro(2)]} />);
    const campo = screen.getByLabelText('Pesquisar por nome, e-mail, papel ou perfil');

    await user.type(campo, 'pessoa2@');
    expect(screen.getByText('Pessoa 2')).toBeInTheDocument();
    expect(screen.queryByText('Pessoa 1')).not.toBeInTheDocument();

    await user.clear(campo);
    await user.type(campo, 'membro');
    expect(screen.getByText('Pessoa 1')).toBeInTheDocument();
    expect(screen.getByText('Pessoa 2')).toBeInTheDocument();
  });

  it('só o TOTAL é anunciado — rolar não põe a contagem no meio da fala', () => {
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={lista(30)} />);

    const total = screen.getByText('30 membros');
    expect(total).toHaveAttribute('aria-live', 'polite');
    // O "Mostrando 12 de" fica FORA da região viva: é o que muda a cada lote.
    expect(screen.getByText(/^Mostrando/)).not.toHaveAttribute('aria-live');
  });

  it('limpar a pesquisa volta a mostrar todos', async () => {
    const user = userEvent.setup();
    render(<MembrosDaEmpresa nomeDaEmpresa="Acme" membros={[membro(1), membro(2)]} />);
    const campo = screen.getByLabelText('Pesquisar por nome, e-mail, papel ou perfil');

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

    await user.type(screen.getByLabelText('Pesquisar por nome, e-mail, papel ou perfil'), 'Pessoa');
    expect(screen.queryByText('Pessoa 13')).not.toBeInTheDocument();
  });
});
