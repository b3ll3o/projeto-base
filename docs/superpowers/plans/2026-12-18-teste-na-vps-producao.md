# Plano — a suíte de teste não sobe container na VPS de produção (issue #234)

> Revisão 1 (2026-12-18): `code-reviewer` (aprovado-com-ressalvas) e
> `test-writer` (reprovado) revisaram a revisão 0. As correções estão
> aplicadas abaixo; a §7 registra o que foi aceito.

## §1. Demanda

Issue #234 (`severity:p2`, `type:gap`): `setupTestDatabase`
(`apps/api/test/testcontainers-helper.ts:125`) sobe container Postgres do
Testcontainers em qualquer host. Na VPS de produção, uma execução interrompida
vazou 4 containers por 59 dias (#229: 95 % de steal, deploy parado).

Issue #229 (`ready-for-human`): **nada a fazer no repo** — a VPS precisa ser
migrada/redimensionada no provedor. Fora deste plano.

## §2. Estado (medido em 2026-12-18)

| Medida | Comando | Resultado |
|---|---|---|
| branch / main | `git branch --show-current` / `git rev-parse origin/main` | `fix/234-teste-na-vps-producao` / `fdf7d4f3` |
| working tree | `git status --short` | 2 untracked: este plano e o snapshot |
| preflight | `pnpm ci:preflight` | exit 0 — 0 erro(s), 2 check(s) skipped |
| marcador na máquina local | `ls /etc/projeto-base` | não existe |
| quem sobe container de teste | `grep -rn "setupTestDatabase(" --include="*.ts" apps \| wc -l` | 30 chamadas, todas no helper (`apps/api/test/testcontainers-helper.ts:126`) ou em specs que o chamam |

Snapshot: `.agents/runs/20261218T135427Z-git.txt`. **Não medidos:** cobertura,
suíte de integração, marcador no runner do GitHub Actions e marcador na VPS
(`ssh` indisponível — a VPS está em 95 % de steal, #229). `pnpm ci:local` roda
antes do push e mede os dois primeiros.

## §3. Decisões

| Decisão | Escolha | Motivo |
|---|---|---|
| Como detectar a VPS | existência de `/etc/projeto-base/docker-compose.vps.yml` | já é o marcador que o deploy e o `infra/vps/garante-no-ar.sh:10` usam por default; sobrevive a troca de hostname e **não exige instalar nada** na VPS |
| Variável de escape | `TESTCONTAINERS_NA_VPS=1` no ambiente do processo | o menor mecanismo; vale para `pnpm`, agent e checkout em `/tmp` |
| Onde mora a regra | `apps/api/test/host-de-producao.ts` + 1 chamada no topo de `setupTestDatabase` | todos os chamadores passam por `setupTestDatabase`; um módulo da decisão é testável sem Docker e sem importar o helper |
| Falha | `throw` com mensagem apontando o runbook | recusar é o objetivo; falhar cedo e explícito |
| Forma da chamada | `recusarHostDeProducao()` — **sem argumentos**, usando os defaults | a ligação é asseverada com `toHaveBeenCalledWith()` |

Fora de escopo (da issue): intervalo do healthcheck da biblioteca; guarda e
teto de CPU da VPS.

## §4. Tasks (TDD: red → green → refactor)

### T1 — spec da decisão (red) → commit

`apps/api/test/config/host-de-producao.spec.ts` (projeto `unit`). O env é
passado como **objeto literal** (mutar `process.env` vaza entre specs do
mesmo worker). O marcador é um **arquivo** real: `mkdtemp` + `writeFileSync`,
removido no `afterEach`.

1. `MARCADOR_DE_PRODUCAO` é exatamente `/etc/projeto-base/docker-compose.vps.yml`
   (o default é o único valor que decide se a guarda age na VPS).
2. marcador existe + `{}` → lança; a mensagem contém `TESTCONTAINERS_NA_VPS`
   **e** `docs/runbooks/deploy-vps-monitoramento.md`.
3. marcador existe + `{ TESTCONTAINERS_NA_VPS: '1' }` → não lança.
4. marcador ausente + `{}` → não lança (dev e CI inalterados).
5. marcador existe + `{ TESTCONTAINERS_NA_VPS: '0' }` → lança (só `1` escapa).

### T2 — módulo da guarda (green) → commit

`apps/api/test/host-de-producao.ts`:
`recusarHostDeProducao(env = process.env, marcador = MARCADOR_DE_PRODUCAO)` —
`existsSync(marcador)` e `env.TESTCONTAINERS_NA_VPS !== '1'` → `throw`.

### T3 — ligação no helper (red → green) → 2 commits

Spec `apps/api/test/config/testcontainers-helper-guarda.spec.ts`. Mocks:
`@testcontainers/postgresql` (`start` rejeita com `Error('start foi chamado')`)
e `node:child_process` (`execSync` lança) — sem mock, a mutação que remove a
guarda chegaria a `prisma migrate deploy` de verdade.

1. Guarda mockada lança `SENTINELA` → `await expect(setupTestDatabase()).rejects.toBe(SENTINELA)`
   (identidade, não substring), `start` nunca chamado, e a guarda foi chamada
   com **nenhum argumento** (`toHaveBeenCalledWith()`).
2. Guarda mockada não lança → rejeita com `start foi chamado` e `start` foi
   chamado 1 vez (com a guarda passando, o helper segue como hoje — CA2 na
   ligação).

Helper: `recusarHostDeProducao()` como primeira linha de `setupTestDatabase`.

### T4 — doc → commit

- `docs/runbooks/deploy-vps-monitoramento.md` (272 linhas; teto 300 → **≤ 28
  linhas novas**): o que a guarda recusa, qual é o marcador, qual é o escape,
  o caso `GARANTE_NO_AR_OVERRIDE` e o que fazer quando ela barra.
- `docs/como-rodar-env.md` §2.1: a chave `TESTCONTAINERS_NA_VPS` é lida pelo
  código e não está em nenhum `.env.example` — a frase "Três chaves" vira
  "Quatro chaves" + 1 bullet. Sem isso o doc mente e nenhum gate pega.

## §5. Verificação

| Comando | O que prova |
|---|---|
| `pnpm --filter @projeto/api exec vitest run --project unit test/config` | T1–T3 verdes; sem Docker |
| mutação: trocar o default do marcador / do env, ou apagar a chamada no helper | a suíte **fica vermelha** (medido) |
| `pnpm ci:preflight` | gates de doc/claims/roteamento |
| `pnpm ci:local` | suíte completa, sem regressão em integração/e2e |

## §6. Riscos

- **Marcador ausente na VPS → a guarda não age (falha aberta).** A existência
  de `/etc/projeto-base/docker-compose.vps.yml` na VPS **não foi medida**
  (ssh indisponível, #229). Confirmar com
  `ssh <vps> test -f /etc/projeto-base/docker-compose.vps.yml` antes de
  considerar a issue fechada. O runbook passa a dizer que o marcador é
  obrigatório na VPS.
- `GARANTE_NO_AR_OVERRIDE` apontando para outro caminho: a guarda continua
  olhando o default e age igual; só o `garante-no-ar` muda de arquivo.
- Falso positivo em dev: alguém com `/etc/projeto-base/docker-compose.vps.yml`
  na máquina — o escape resolve e o runbook explica.

## §7. Revisão do plano — o que mudou

| Finding | Origem | Destino |
|---|---|---|
| default do marcador sem asserção (blocker) | test-writer | T1.1 |
| ligação sem asserção dos argumentos (blocker) | test-writer | §3 + T3.1 |
| `rejects` por substring (major) | test-writer | T3.1 (identidade) |
| `start`/`execSync` sem mock (major) | test-writer | T3 |
| runbook não asseverado na mensagem (major ×2) | ambos | T1.2, T2 |
| `docs/como-rodar-env.md` mente com a 4ª chave (major) | code-reviewer | T4 |
| marcador na VPS não verificado (major) | code-reviewer | §2, §6 |
| env por objeto, marcador como arquivo (minor ×2) | ambos | T1 |
| direção positiva da ligação (minor ×2) | ambos | T3.2 |
| granularidade de commit (minor) | code-reviewer | §4 |
| working tree, linha 125, CI não medido (minor/nit) | code-reviewer | §2 |
| motivo contraditório do módulo novo (minor) | code-reviewer | §3 |
| orçamento de linhas do runbook (nit) | code-reviewer | T4 |

Não aceito: caso de teste com **diretório** no lugar do marcador. `existsSync`
aceita diretório, mas um diretório chamado `docker-compose.vps.yml` não é uma
forma que a VPS produza; o caso só mediria o `existsSync`.

## §8. Revisão do diff (2026-12-18) — o que mudou

Revisores do diff: `code-reviewer`, `tdd-enforcer`, `documentation-specialist`
(os três: aprovado-com-ressalvas).

| Finding | Origem | Destino |
|---|---|---|
| ligação sem commit vermelho na história (major) | tdd-enforcer | T3 dividido em 2 commits (`11dbb885` vermelho, `3046d413` verde) |
| default do marcador e do env sem dente (major) | tdd-enforcer | `test/config/host-de-producao-default.spec.ts`; mutações medidas vermelhas |
| runbook sem ação para tornar a guarda efetiva (minor) | code-reviewer | §5.4 do runbook |
| números do incidente repetidos fora do dono (minor) | documentation-specialist | §5.4 referencia a issue #234 |
| escape exemplificado só com `test:integration` (minor) | documentation-specialist | §5.4 cita `test:integration` e `test:e2e` |
| `app.module.ts:26-31` errado, pré-existente (major) | documentation-specialist | `docs/como-rodar-env.md` → `:85` e `:88` |
| contagem "Quatro" sem comando (minor) | documentation-specialist | comando na própria linha |
| plano enumera 2 chamadores e cita linha 125 (minor/nit) | documentation-specialist | §2 e §3 corrigidos |

**Não resolvido — fora do repo:** a existência do marcador na VPS. `ssh
root@187.77.204.108` respondeu `Permission denied (publickey,password)`; a
issue #234 só fecha depois de `ssh <vps> test -f
/etc/projeto-base/docker-compose.vps.yml && echo ok`.
