# Plano — os 5 PRs e a issue abertos, resolvidos em UM PR

- **Data:** 2026-12-15
- **Branch:** `fix/pendencias-prs-e-issues-abertas`
- **Base:** `origin/main` = `2b7cdfe8` (CI verde: `gh run view 49578554587`)
- **Origem:** `gh pr list --state open` → 5; `gh issue list --state open` → 1 (#227)
- **State snapshot:** não gerado — a §6 da convenção `state-aware-planning` isenta
  dep bump trivial e patch só de doc. O estado que o plano usa foi medido abaixo.

## 1. O que está aberto e por que cada item está vermelho

| Item | Conteúdo | CI |
|---|---|---|
| #226 | `@eslint/js` 9.39.5 → 10.0.1 | 🔴 `preflight` + `review-comment` |
| #225 | `eslint-config-next` 15.5.29 → 16.5.1 | 🔴 `preflight` + `review-comment` |
| #224 | `react-hook-form` 7.92.0 → 7.93.0 | 🔴 só `review-comment` |
| #223 | `@playwright/test` 1.65.0 → 1.66.0 | 🔴 só `review-comment` |
| #222 | `pino-pretty` 11.3.0 → 13.2.0 | 🔴 `preflight` + `review-comment` |
| #227 | issue `monitoramento` — "Homologação fora do ar" | — |

### 1.1 O `review-comment` vermelho é o mesmo nos 5: ninguém revisou

`gh api repos/b3ll3o/projeto-base/actions/jobs/151536114448/logs` (PR #224):

```
pr-review-gate: o PR não tem nenhum comentário de revisão com o marcador <!-- pr-review -->.
```

É a regra de [`pr-review.md`](../../../.agents/specs/conventions/pr-review.md): todo PR
precisa de ≥ 1 comentário com o marcador. Publicar o comentário re-dispara o gate
(`on: issue_comment`), que fica verde.

### 1.2 O `preflight` vermelho dos 3 de major é o gate de frescor

`gh api repos/b3ll3o/projeto-base/actions/jobs/151536917014/logs` (PR #226):

```
• frescor das dependências (a major pendente tem dono e motivo)... ✗
pendência envelheceu: '@eslint/js' está em '^10.0.1' (major 10) e a pendência em
'.tooling/scripts/ci/dependencias-major-pendentes.json' diz que a major 10 NÃO sobe agora.
```

O gate **exige** a pendência enquanto a major não sobe (`check-dependency-freshness.ts:319`:
"major não declarada … Ou declare a pendência com o motivo, ou suba a major"). Um PR de
major que a pendência declara **não pode** ficar verde sozinho: ou a major sobe **com** a
remoção da pendência, ou o PR fecha.

## 2. Decisão por item, com a medida

### 2.1 #226 `@eslint/js` 10 — **fechar** (peer incompatível)

`npm view @eslint/js@10.0.1 peerDependencies --json` → `{"eslint": "^10.0.0"}`.
O repo declara `eslint: ^9.39.5` em `apps/api/package.json:34` e `apps/web/package.json:55`.
Subir o `@eslint/js` sozinho deixa o par fora do peer. A pendência `eslint` (major 10)
continua válida.

### 2.2 #225 `eslint-config-next` 16 — **fechar** (plugin do next 16, app no next 15)

`npm view eslint-config-next@16.5.1 dependencies --json` → `"@next/eslint-plugin-next": "16.5.1"`.
O app roda `next: ^15.5.29` (`apps/web/package.json:35`). E o pacote **não é importado** em
lugar nenhum do código — MEDIDO: `grep -rn "eslint-config-next" --include=*.mjs --include=*.js
--include=*.ts .` → **0** resultados. A string só existe em `apps/web/package.json:56` e nos
dois JSON de majors de `.tooling/scripts/ci/`. Órfão, e a major acompanha o `next` 16
(pendência `next` e `eslint-config-next`).

### 2.3 #222 `pino-pretty` 13 — **adotar** (a pendência não se sustenta)

A pendência diz: "o formatador do pino-http usa as opções do pino-pretty v11". O repo usa
**duas** opções — `apps/api/src/app.module.ts:149`:
`transport: { target: 'pino-pretty', options: { singleLine: true, colorize: true } }`, e só
fora de produção. MEDIDO:

- `tar -xzOf pino-pretty-{11.3.0,13.2.0}.tgz package/index.js | grep -oE "singleLine|colorize"`
  → as duas opções existem nas duas versões.
- smoke com `pino@10.4.0` (a versão do lockfile) + `pino-pretty@13.2.0` e as opções do repo →
  linha formatada, exit 0.

A major sobe **neste PR**, junto com a remoção da pendência — os dois no mesmo commit, porque
o gate acusa "major não declarada" se a pendência sair antes do bump.

### 2.4 #224 e #223 — **revisar e mergear**

`preflight`, `quality` (inclui `test:e2e` do web com `playwright install`) e
`docker-build-prod` verdes. Falta só a revisão (§1.1). O merge de um rebaseia o outro pelo
`pnpm-lock.yaml` (os dois sobem `@babel/runtime` 7.29.17 → 7.29.19): mergeia um, espera o
CI do outro re-rodar, mergeia o segundo.

**O que a execução mediu e o plano não previa:** publicar a revisão **como review**
(`gh pr review --comment`) é o que vira o gate no head do PR — o `gh pr comment` dispara o
gate no SHA da `main`, não no do PR. E um `review-comment` **vermelho antigo no mesmo SHA**
não é substituído pelo verde: o ruleset continuou acusando
`Required status check "review-comment" is failing` (MEDIDO: `PUT /pulls/224/merge` → 405)
com o verde de 2026-12-15 e o vermelho de 2026-12-14 no mesmo commit. Só um SHA novo limpa:
`@dependabot rebase` (o Dependabot não aceita push de maintainer neste repo —
`maintainerCanModify: false`). Cada rebase re-rodou o CI inteiro.

### 2.5 #227 — **fechar com a medida**; a causa fica rastreada em issue nova

O site responde: `curl -sS -m 25 -o /dev/null -w '%{http_code} %{time_total}'
https://base.andreazzi.tech/login` → `200` em 1,5–4,2 s (6 amostras, 2026-12-15). O monitor
fecha a issue quando o `GET /login` volta a 200.

A causa **não é do repo** e não tem conserto aqui. MEDIDO na VPS (`187.77.204.108`):

| Medida | Comando | Resultado |
|---|---|---|
| steal do host | `top -b -n 2 -d 5 \| grep '^%Cpu'` | `95–96 %st`, 0 % idle |
| carga | `uptime` | load 46–50 em **2** vCPU |
| handshake SSH | `ssh -vv root@vps true` | ~40 s até o KEX concluir |
| deploy | `gh run list --workflow=deploy.yml` | 6 falhas seguidas desde 2026-12-09; última em 2026-12-15, `ssh: connect to host port 22: Connection timed out` (3 × 10 s) |
| código na VPS | `git -C /srv/projeto-base log -1` | `ffa34a7` (2026-12-11) — o merge do #221 nunca chegou |
| watchdog | `systemctl list-unit-files \| grep garante` | vazio — o `garante-no-ar` do #221 nunca foi instalado |

O host da VPS rouba a CPU: o guest não tem CPU, o `sshd` não responde a tempo, o deploy não
entra, e o timer que religaria a stack nunca foi instalado porque quem o instala é o deploy.
Isto é do provedor (migrar/redimensionar a VPS). Fica em **issue nova**, com a medida.

## 3. Tasks

| # | Task | Arquivos | Verificação |
|---|---|---|---|
| T1 | Branch `fix/pendencias-prs-e-issues-abertas` a partir de `origin/main` | — | `git branch --show-current` |
| T2 | Subir `pino-pretty` para `^13.2.0` + `pnpm install` (lockfile) + remover a pendência (`total` 18 → 17) | `apps/api/package.json`, `pnpm-lock.yaml`, `.tooling/scripts/ci/dependencias-major-pendentes.json` | `pnpm ci:preflight` |
| T3 | Runbook §4: o timeout de SSH pode ser steal do host (medir `%st`); o timer `garante-no-ar` só existe depois de um deploy que entrou | `docs/runbooks/deploy-vps-monitoramento.md` | `pnpm ci:preflight` |
| T4 | Revisar #224 e #223 (1 specialist por PR), publicar o comentário com `<!-- pr-review -->`, mergeiar os dois | — | `gh pr checks` verde; `gh pr merge --squash` |
| T4b | Depois do merge do #223: corrigir a claim `^1.65.0` que vira falsa — achado da revisão do PR (`docs/STACK.md:86,92`, `docs/MONOREPO.md:88`) | `docs/STACK.md`, `docs/MONOREPO.md` | `grep -n "1.65.0" docs/STACK.md docs/MONOREPO.md` → 0 |
| T5 | Fechar #226, #225 com a medida (§2.1, §2.2); comentar #222 apontando este PR | — | `gh pr view <n> --json state` |
| T6 | Fechar #227 com a medida; abrir a issue do deploy/VPS | — | `gh issue view 227 --json state` |
| T7 | Revisão do diff por agent que não implementou; corrigir; commit; push; abrir o PR | — | `gh pr view` |

### 3.1 Ordem

T4 → T4b → T2 → T3 → T5 → T6 → T7. A claim de versão do Playwright (T4b) só é verdadeira
depois do merge do #223; por isso os merges vêm primeiro.

## 4. O que este plano **não** faz

- **Não mexe na VPS.** O steal é do host; um deploy agora custaria CPU que o guest não tem.
- **Não instala o `garante-no-ar`** nem religa nada por SSH: é o deploy que instala, e o
  deploy não entra.
- **Não mexe no `.github/dependabot.yml`**: o repo decidiu que quem segura a major é o gate
  de frescor, não o bot.
- **Não adota `eslint` 10, `next` 16 nem `eslint-config-next` 16**: são migrações com
  decisão de produto declarada.
