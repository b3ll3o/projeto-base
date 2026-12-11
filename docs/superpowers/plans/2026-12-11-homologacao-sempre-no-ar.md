# Plano — homologação sempre no ar (2026-12-11)

## §1. Diagnóstico (medido em 2026-12-11)

Sintoma: `https://base.andreazzi.tech/` respondia **502** (nginx) desde o deploy
de 2026-12-09 16:24 UTC. Ninguém soube por ~2 dias.

Cadeia causal, cada elo medido:

1. `docker compose up -d` (deploy de 2026-12-09 e de 2026-12-10) **aborta** com
   `dependency failed to start: container projeto-base-api is unhealthy`.
2. O `web` depende da `api` com `condition: service_healthy`. A `api` leva
   **~155 s** do start ao Nest no ar (`prisma migrate deploy` + `prepara-papeis`;
   MEDIDO: container start 21:53:08Z, `Starting Nest application` 21:55:43Z).
   O healthcheck da `api` dá `start_period: 20s` + `retries: 3` × `interval: 10s`
   → o Compose desiste em ~43 s (MEDIDO: `Started` 21:53:08Z → `Error` 21:53:51Z).
3. O `web` fica em estado **`Created`** (nunca iniciado) e o script de deploy
   (`set -euo pipefail`) aborta sem recuperar. O nginx faz proxy para
   `127.0.0.1:8081`, onde nada escuta → **502 permanente**.
4. Não existe monitoramento nem alerta: a falha ficou invisível por 2 dias.
   O `/api/health` público é um handler do Next
   (`apps/web/app/api/health/route.ts`): responde 200 sem consultar a `api`.
   O caminho público que exercita o backend não existe — a `api` só é chamada
   server-side por Server Actions, e o nginx faz proxy só para o `web`.
5. Deploy de 2026-12-11 falhou antes disso: `ssh: connect to host port 22:
   Connection timed out` (uma tentativa, sem retry).
6. Defeito lateral na mesma stack: o `worker` está `unhealthy` desde 2026-12-04.
   Ele usa a imagem da `api` e **herda o healthcheck HTTP** dela, mas não é HTTP.
   Além disso, o `.env.production` da VPS **não tem `REDIS_URL`** (o exemplo do
   repo tem `redis://redis:6379`), e o worker tenta `127.0.0.1:6379` →
   `ECONNREFUSED` → a fila de email não é consumida.

Restauração imediata (já feita, fora do repo): `compose up -d web` na VPS →
`/login` 200 e `/api/health` `{"status":"ok"}` às 15:02Z.

## §2. O que este plano entrega

| # | Entrega | Onde |
|---|---|---|
| T1 | `start_period` do healthcheck da `api` comporta o boot real | `docker-compose.yml` |
| T2 | `worker` não herda o healthcheck HTTP da imagem da `api` | `docker-compose.yml` |
| T3 | Auto-recuperação na VPS: timer systemd que religa a stack se o health cair | `infra/vps/` (novo) |
| T4 | Monitor externo: workflow agendado que abre/atualiza/fecha issue quando o site cai | `.github/workflows/` (novo) |
| T5 | Deploy com retry de conexão SSH | `.github/workflows/deploy.yml` |
| T6 | `REDIS_URL` no `.env.production` da VPS (fila de email volta) | VPS (fora do repo) |
| T7 | Runbook: diagnóstico + operação do monitor e da auto-recuperação | `docs/runbooks/` |
| T8 | Testes de regressão do incidente | `tooling/scripts/` (novo) |

Fora de escopo (nomeado, não feito):

- Serviço externo de uptime (UptimeRobot e afins) — exige conta; o T4 cobre o
  mesmo com o que o repo já tem.
- Notificação por e-mail/Slack — o T4 notifica por issue do GitHub.
- Monitor externo que enxergue a `api`: ela não é exposta (decisão de segurança
  em `deploy-vps.md` §1.5) e o `/api/health` público não consulta a `api`. Expor um
  caminho de health da `api` no nginx, ou fazer o handler do `web` consultar a
  `api`, é mudança de postura que este plano não faz. A `api` é coberta pelo
  timer do T3 (que religa) — sem alerta externo.

## §3. Tasks

### T1 — `start_period` da `api` (compose)

`docker-compose.yml`, serviço `api`: `start_period: 20s` → `240s`.

- O boot medido é ~155 s; 240 s dá margem de ~55 %.
- **Efeito colateral declarado:** o `up -d` do deploy passa a bloquear até
  ~270 s (240 + 3 × 10) antes de falhar, contra ~43 s hoje. O job `deploy` tem
  `timeout-minutes: 30` e a espera por `curl` do script roda **depois** do
  `up -d` retornar — não há regressão de tempo.
- `apps/api/Dockerfile:89` continua com `--start-period=20s`: é o default da
  imagem para quem roda sem Compose. Para o serviço `api` a fonte é o Compose;
  para o `worker` vale o T2.
- **Limite declarado:** o boot cresce com o número de migrations. Se passar de
  ~270 s, o `up -d` volta a abortar — o T3 e o T4 religam e alertam, mas o
  deploy falha.

### T2 — healthcheck do `worker` (compose)

`docker-compose.yml`, serviço `worker`: `healthcheck: { disable: true }`, sem
`test:`. O processo não serve HTTP; o probe herdado da imagem só gera
`unhealthy` permanente.

**Limite declarado:** sem healthcheck, um worker travado sem sair do processo
fica invisível (o `restart: unless-stopped` só cobre EXIT).

### T3 — auto-recuperação na VPS (`infra/vps/`)

`infra/vps/garante-no-ar.sh` — a cada minuto:

1. Se `curl -fsS` em `WEB_URL` (`http://127.0.0.1:8081/api/health`) **e** em
   `API_URL` (`http://127.0.0.1:8080/api/v1/health`) passam: remove o marcador
   e sai 0.
2. Se `pgrep -f deploy-projeto-base` casa: há deploy em curso — sai 0 sem agir
   (o health falha de propósito durante o boot da `api`).
3. Primeira falha: grava o marcador `/run/garante-no-ar-projeto-base.falha` e
   sai 0. **Segunda falha consecutiva:** age e remove o marcador.
4. Ação: `cd` em `APP_DIR`; se a `api` não responde, `docker compose … restart
   api` e espera até 300 s pelo health; depois `docker compose … up -d web`; se
   o `web` ainda não responde, `docker compose … restart web` e espera até 60 s.
   Sai ≠ 0 se o `web` não voltou.
5. Sem `--remove-orphans` (não apaga container descartável do operador) e sem
   `--wait` (a ordem é do script, não do Compose).

Seams para teste (default = valor da VPS): `GARANTE_NO_AR_DIR`,
`GARANTE_NO_AR_OVERRIDE`, `GARANTE_NO_AR_WEB_URL`, `GARANTE_NO_AR_API_URL`,
`GARANTE_NO_AR_MARCADOR`.

Units:

- `infra/vps/garante-no-ar.service`: `Type=oneshot`, `TimeoutStartSec=600`
  (pior caso: 300 s da `api` + 60 s do `web` + folga).
- `infra/vps/garante-no-ar.timer`: `OnCalendar=*-*-* *:*:00`,
  `Persistent=true`. **Não** usar `OnUnitActiveSec`: com unit `failed` o timer
  não rearma, e `Persistent` só vale para `OnCalendar`.

Instalação (root, na VPS), documentada no runbook:

```bash
install -m 755 infra/vps/garante-no-ar.sh /usr/local/bin/garante-no-ar-projeto-base
install -m 644 infra/vps/garante-no-ar.service infra/vps/garante-no-ar.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now garante-no-ar.timer
systemctl list-timers garante-no-ar.timer   # conferência
```

### T4 — monitor externo (`.github/workflows/monitor-homologacao.yml`)

- `on: schedule: cron '*/5 * * * *'` + `workflow_dispatch`.
- `runs-on: ubuntu-24.04`; `permissions: issues: write, contents: read`;
  `concurrency` de grupo único com `cancel-in-progress: false` (cancelar
  perderia o alerta).
- Passo `check` (`id: check`, `continue-on-error: true`): `curl -sS -m 20 -o
  /dev/null -w '%{http_code}' https://base.andreazzi.tech/login`, guardando
  `rc` e a saída; exige 200. É o caminho público do usuário — **não** o
  `/api/health` que não consulta a `api`.
- Passo `alerta` (`if: steps.check.outcome == 'failure'`): `gh label create
  monitoramento --force`; `gh issue list --label monitoramento --state open
  --json number --limit 1`; se há issue, comenta; senão cria com corpo gerado
  por `--body-file` (URL, horário UTC, `rc`, saída do `curl`).
- Passo `recuperado` (`if: steps.check.outcome == 'success'`): se há issue
  aberta, `gh issue close <n> --comment`.
- Todo passo que usa `gh` recebe `env: GH_TOKEN: ${{ github.token }}` e
  `GH_REPO: ${{ github.repository }}`.
- Silenciar: o job inteiro tem `if: vars.MONITOR_HOMOLOGACAO_ATIVO != 'false'`.
- Nenhuma action de terceiro — só `run:` e `gh`. O arquivo **não escreve** a
  palavra `uses` seguida de dois-pontos em nenhuma linha, nem em comentário
  (gate `check-ci-action-pinning`).
- **Limite declarado:** o GitHub atrasa e enfileira agendados (10–30 min é
  comum) e os desativa após 60 dias de repo inativo. O monitor não substitui o
  timer da VPS; `workflow_dispatch` é a verificação manual.

### T5 — retry de SSH no deploy

`.github/workflows/deploy.yml`, passo "Deploy na VPS": `-o ConnectionAttempts=3`
e `-o ServerAliveInterval=15 -o ServerAliveCountMax=4`, antes do `--`. Medido:
a run de 2026-12-11 morreu em `Connection timed out` na primeira tentativa.
Pior caso com a VPS fora: ~30 s. Falha de autenticação **não** é retentada.

Isto não cobre o modo de falha principal (o `up -d` que aborta): quem cobre é
T1 (a espera comporta o boot) e T3 (religa se sobrar container parado).

### T6 — `REDIS_URL` na VPS

Pré-condição dura: o checkout em `/srv/projeto-base` tem de estar num SHA com
T1 — conferir com `grep -n 'start_period: 240s' docker-compose.yml` **antes**
de recriar. Recriar com o compose antigo reproduz a queda.

1. `git fetch origin` + `git checkout --detach <sha-da-branch>` em `/srv/projeto-base`.
2. Acrescentar `REDIS_URL=redis://redis:6379` ao `.env.production`
   (mesmo valor de `.env.production.example:215`).
3. Conferir `redis` healthy; `compose up -d redis worker api` (a `api` passa a
   usar o Redis; o `worker` depende de `redis: service_healthy`).
4. Janela combinada: a `api` fica ~155 s fora; parar o timer do T3 durante a
   janela (`systemctl stop garante-no-ar.timer`).

Verificação: `docker logs projeto-base-worker` sem `ECONNREFUSED` e com a
mensagem de fila no ar; `curl` em `8080` e `8081` com 200. **Não** vale olhar
`unhealthy` do worker — depois do T2 ele não tem healthcheck.

### T7 — runbook

`docs/runbooks/deploy-vps.md` está com **300 linhas** (teto do `check-doc-size`).
A §3 "Diagnóstico" **sai** do arquivo atual para o irmão novo
`docs/runbooks/deploy-vps-monitoramento.md` (split, não corte), com ponteiro
nos dois sentidos. No irmão, os ponteiros "ver §1.4"/"ver §4.2" viram links
relativos (`deploy-vps.md#…`), conferidos pelo `check-doc-refs`.

O irmão documenta: a cadeia causal do incidente; o timer (instalação, status,
log, como parar); o monitor (o que verifica, o que **não** verifica, como
silenciar, como reagir); a tabela de diagnóstico ampliada; e que o override
`/etc/projeto-base/docker-compose.vps.yml` **não pode** redefinir healthcheck
(caso não coberto por gate).

Antes do `pnpm ci:preflight`: `git add -N` no irmão novo (o `check-doc-size`
mede só arquivo rastreado) e `wc -l` nos dois arquivos.

### T8 — testes de regressão

- `tooling/scripts/compose-homologacao-no-ar.spec.ts`: `docker compose config`
  com stub de `.env.production` e máscara de segredos (mesmo padrão de
  `compose-observability-profile.spec.ts`). Afirma: (a) `start_period` da `api`
  parseado como duração ≥ 240 s (o render sai como `4m0s`, não `240s`);
  (b) healthcheck do `worker` com `disable: true`; (c) `web` depende da `api`
  com `service_healthy`.
- `tooling/scripts/garante-no-ar.spec.ts`: roda `infra/vps/garante-no-ar.sh`
  com `curl` e `docker` stub num diretório temporário no `PATH`, cada chamada
  gravada num arquivo. Casos: (a) health ok → `docker` não é chamado;
  (b) `web` 200 e `api` falhando, duas execuções → `docker` é chamado na
  segunda, não na primeira; (c) marcador removido depois de health ok.

## §4. Ordem e verificação

1. T8 (red) → T1, T2 (green) → T3, T4, T5, T7.
2. `pnpm ci:preflight` + `pnpm tooling:test` (com o irmão do T7 em `git add -N`).
3. Revisão do diff por agent diferente de quem implementou; correções; commit
   em branch; push; PR.
4. T6 na VPS, **depois** do push (o SHA da branch existe no `origin`), com a
   pré-condição do T1 conferida. T3 instalado na VPS depois do merge.

## §5. Riscos

| Risco | Mitigação |
|---|---|
| Timer religa container parado de propósito | Parar o timer (`systemctl stop garante-no-ar.timer`) — documentado |
| Timer disputa com o deploy | `pgrep -f deploy-projeto-base` aborta a ação; duas falhas consecutivas |
| `start_period` maior atrasa o diagnóstico de `api` quebrada | T3 e T4 não dependem do healthcheck do Compose |
| Boot da `api` passar de ~270 s | Limite declarado; T3/T4 religam e alertam, o deploy falha |
| Agendado atrasar ou ser desativado | Limite declarado no runbook; T3 é a defesa que não depende do GitHub |
| Override da VPS redefinir healthcheck | Declarado no runbook; fora do alcance de gate |
