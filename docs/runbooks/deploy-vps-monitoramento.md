# Runbook — monitor e auto-recuperação da homologação

> Parte do [runbook de deploy na VPS](./deploy-vps.md) (§3). O deploy sobe a
> aplicação; este arquivo é o que a mantém no ar e o que avisa quando ela cai.

Legenda: **✅ medido** = executado, com saída observada · **📖 lido do código** =
derivado do YAML/script, não executado.

---

## §1. O incidente de 2026-12-09 — por que ficou 2 dias fora do ar ✅ medido

Sintoma: `https://base.andreazzi.tech/` respondia **502** (nginx) desde o
deploy de 2026-12-09 16:24 UTC. Ninguém soube até 2026-12-11.

| Elo | O que aconteceu |
|---|---|
| 1 | `docker compose up -d` abortou com `dependency failed to start: container projeto-base-api is unhealthy` (2026-12-09 e 2026-12-10) |
| 2 | O `web` depende da `api` com `condition: service_healthy`; a `api` leva **~155 s** do start ao Nest no ar (`prisma migrate deploy` + `prepara-papeis.sh`); o healthcheck dava `start_period: 20s` + 3 × 10 s → o Compose desistia em **~43 s** |
| 3 | O `web` ficava em **`Created`** (nunca iniciado), o script de deploy abortava sem recuperar, e o nginx — que faz proxy para `127.0.0.1:8081` — devolvia 502 |
| 4 | Não havia monitoramento nem alerta |
| 5 | O deploy de 2026-12-11 falhou antes disso: `ssh: connect to host port 22: Connection timed out`, uma tentativa, sem retry |

O que mudou desde então:

- `start_period` do healthcheck da `api`: `20s` → **`240s`** (`docker-compose.yml`).
  O `up -d` agora espera até ~270 s. **Limite:** o boot cresce com o número de
  migrations; se passar de ~270 s o deploy volta a falhar — o timer do §2
  religa a stack.
- `worker` com `healthcheck: disable: true` — ele usa a imagem da `api` e
  herdava o probe HTTP dela; ficou `unhealthy` de 2026-12-04 a 2026-12-11 (7 dias)
sem servir HTTP.
  **Limite:** sem healthcheck, um worker travado sem sair do processo fica
  invisível.
- Retry de SSH no `deploy.yml` (`ConnectionAttempts=3`, `ServerAliveInterval=15`,
  `ServerAliveCountMax=4`). Falha de autenticação **não** é retentada; com a VPS
  fora, o pior caso é ~30 s.

---

## §2. Auto-recuperação — o timer `garante-no-ar` ✅ medido (spec com stubs), 📖 (units)

`infra/vps/garante-no-ar.sh` roda a cada minuto pelo `garante-no-ar.timer`. Ele
**religa a stack**; não é um alerta.

O que ele faz, em ordem:

1. `curl` em `http://127.0.0.1:8081/api/health` (web) e
   `http://127.0.0.1:8080/api/v1/health` (api). Os dois passando: remove o
   marcador e sai.
2. `pgrep -f deploy-projeto-base` casou: há deploy em curso — sai sem agir (o
   health da `api` falha de propósito durante o boot).
3. Primeira falha: grava `/run/garante-no-ar-projeto-base.falha` e sai. **A
   segunda falha consecutiva** age.
4. Ação: se a `api` não responde, `docker compose … restart api` e espera até
   ~300 s; depois `timeout 180 docker compose … up -d web`; se o `web` não
   responde em ~60 s, `docker compose … restart web` e espera mais ~120 s. Sai
   ≠ 0 se o `web` não voltou. Pior caso ~660 s — por isso o
   `TimeoutStartSec=900` do unit.

Sem `--remove-orphans` (não apaga container descartável do operador) e sem
`--wait` (a ordem é do script). O `timeout 180` do `up -d web` é o que impede o
systemd de matar o unit no meio — e o `web` voltar a ficar em `Created`.

### §2.1 Instalação (root, na VPS)

```bash
install -m 755 infra/vps/garante-no-ar.sh /usr/local/bin/garante-no-ar-projeto-base
install -m 644 infra/vps/garante-no-ar.service infra/vps/garante-no-ar.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now garante-no-ar.timer
```

### §2.2 Operação

```bash
systemctl list-timers garante-no-ar.timer      # está armado? quando roda de novo?
systemctl status garante-no-ar.service         # a última execução
journalctl -u garante-no-ar.service -n 50      # o log: "[garante-no-ar] stack religada"
systemctl stop garante-no-ar.timer             # parar de propósito (container parado à mão, manutenção)
```

O timer usa `OnCalendar=*-*-* *:*:00` com `Persistent=true` — **não**
`OnUnitActiveSec`, que não rearma com o unit em `failed`.

⚠️ O override `/etc/projeto-base/docker-compose.vps.yml` **não pode** redefinir
`healthcheck`/`start_period`: o spec `tooling/scripts/compose-homologacao-no-ar.spec.ts`
mede só o compose do repo, e esse caso não é coberto por gate.

---

## §3. Monitor externo — `monitor-homologacao.yml` 📖 lido do código

Workflow agendado do GitHub Actions (cron de 5 min) que confere o site **de
fora** e abre, atualiza ou fecha uma issue com a label `monitoramento`.

| Item | Valor |
|---|---|
| O que verifica | `GET https://base.andreazzi.tech/login` → 200 |
| O que **não** verifica | a `api` — ela não é exposta, e o `/api/health` público é um handler do Next que responde 200 **sem consultar a `api`** |
| Na falha | cria a label (se falta), procura issue aberta com a label, comenta nela ou cria uma nova |
| Na recuperação | fecha a issue aberta com um comentário |
| Silenciar | variável de repositório `MONITOR_HOMOLOGACAO_ATIVO=false` |
| Verificação manual | `gh workflow run monitor-homologacao.yml` |

**Limites:** o GitHub atrasa e enfileira agendados (10–30 min é comum) e os
desativa após 60 dias de repo inativo. O monitor **não** substitui o timer do
§2 — ele avisa, o timer religa.

Como reagir a uma issue `Homologação fora do ar`:

```bash
ssh vps 'systemctl status garante-no-ar.service; docker ps --filter name=projeto-base'
gh run list --workflow=monitor-homologacao.yml --limit 5
```

---

## §4. Diagnóstico

| Sintoma | Causa | O que fazer |
|---|---|---|
| 502 no site, `projeto-base-web` em `Created` | o `up -d` abortou antes de iniciar o `web` (dependência da `api` não saudável) | `docker compose … up -d web`; ver o log da `api` |
| `dependency failed to start: container projeto-base-api is unhealthy` | o boot da `api` passou do `start_period` (240 s) | `docker logs projeto-base-api --tail 40`; o timer do §2 religa |
| Job verde, app fora do ar | o health do container delay — o job mede o health **de dentro** do container | `docker logs projeto-base-api --tail 40` |
| `Bootstrap falhou: ALLOWED_ORIGINS` | o compose rodou **sem** `--env-file` | §1.4 de [`deploy-vps.md`](./deploy-vps.md) |
| `Permission denied (publickey)` | a chave do secret não é a de `ci-deploy-projeto-base` | `ssh-keygen -lf ~/.ssh/ci_deploy_vps.pub` e compare com o `authorized_keys` |
| `Host key verification failed` | a linha do `known_hosts` está sem o prefixo de host, ou o host foi recriado | §1.1 de [`deploy-vps.md`](./deploy-vps.md) |
| `ssh: connect to host port 22: Connection timed out` | a VPS não respondeu em 3 × 10 s | `ssh vps 'uptime'`; re-disparar com `gh workflow run deploy.yml` |
| `deploy: commit <sha> nao encontrado` | o SHA não está no `origin` baixado | o workflow passa `github.sha` do push — se a branch foi reescrita, o SHA sumiu |
| `sudo: a password is required` | o `sudoers` não tem a linha, ou o script mudou de caminho | `/etc/sudoers.d/deploy-projeto-base` — o caminho tem que bater com o do `command=` |
| `sh: 1: ./node_modules/.bin/prisma: not found` | o seed subiu com `-v`, que substitui o `node_modules` da imagem | §4.2 de [`deploy-vps.md`](./deploy-vps.md) |
| `worker` com `ECONNREFUSED 127.0.0.1:6379` | falta `REDIS_URL` no `.env.production` da VPS | acrescentar `REDIS_URL=redis://redis:6379` e recriar; ver §5 |

---

## §5. `REDIS_URL` na VPS

O `.env.production` da VPS precisa de `REDIS_URL=redis://redis:6379` (o mesmo
valor de `.env.production.example`) — sem ela o `worker` tenta
`127.0.0.1:6379` e a fila de email não é consumida. ✅ MEDIDO 2026-12-11: a
chave faltava e o `worker` estava `unhealthy` desde 2026-12-04.

⚠️ Recriar a `api` **exige** um checkout com `start_period: 240s` em
`/srv/projeto-base` — conferir com `grep -n 'start_period: 240s'
docker-compose.yml` antes. Com o compose antigo, recriar a `api` reproduz a
queda (o `web` fica em `Created`).

```bash
cd /srv/projeto-base && git fetch origin && git checkout --detach <sha>
# acrescentar REDIS_URL=redis://redis:6379 ao .env.production
systemctl stop garante-no-ar.timer     # a api fica ~155 s fora; não deixar o timer agir
docker compose --env-file .env.production -f docker-compose.yml \
  -f /etc/projeto-base/docker-compose.vps.yml up -d redis worker api
systemctl start garante-no-ar.timer
docker logs projeto-base-worker --tail 20   # sem ECONNREFUSED
```

---

## §6. Ver Também

- [`deploy-vps.md`](./deploy-vps.md) — o deploy na VPS, do push ao app no ar.
- [`docs/como-rodar.md`](../como-rodar.md) — o runbook canônico.
