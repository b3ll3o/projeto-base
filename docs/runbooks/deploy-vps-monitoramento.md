# Runbook — monitor e auto-recuperação da homologação

> Parte do [runbook de deploy na VPS](./deploy-vps.md) (§3). O deploy sobe a
> aplicação; este arquivo é o que a mantém no ar e o que avisa quando ela cai.

Legenda: **✅ medido** = executado, com saída observada · **📖 lido do código** =
derivado do YAML/script, não executado · **⏳ pendente** = ainda não aplicado na
VPS; o runbook descreve o que fazer, não o que já está lá.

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
  migrations; se passar de ~270 s o deploy volta a falhar, e o timer do §2
  também não resolve — o Docker marca a `api` `unhealthy` e o timer a reinicia,
  sem nunca a ver saudável. O conserto é aumentar o `start_period`.
- `worker` com `healthcheck: disable: true` — ele usa a imagem da `api` e
  herdava o probe HTTP dela; ficou `unhealthy` de 2026-12-04 a 2026-12-11
  (7 dias) sem servir HTTP.
  **Limite:** sem healthcheck, um worker travado sem sair do processo fica
  invisível — pendência com dono no §5.3.
- Retry de SSH no `deploy.yml` (`ConnectionAttempts=3`, `ServerAliveInterval=15`,
  `ServerAliveCountMax=4`). Falha de autenticação **não** é retentada; com a VPS
  fora, o pior caso é ~30 s.

---

## §2. Auto-recuperação — o timer `garante-no-ar` ✅ medido (spec com stubs), 📖 (units)

> **✅ Instalado na VPS em 2026-12-15**, à mão (§2.1;
> `ssh deployer@vps 'systemctl is-enabled garante-no-ar.timer'` → `enabled`). O script de deploy **não**
> instala o timer (MEDIDO 2026-12-15: `ssh deployer@vps 'grep -c "garante\|systemctl\|install -m" /usr/local/bin/deploy-projeto-base'` → 0).
> Sem o timer, **nada religa a stack sozinho**.

`infra/vps/garante-no-ar.sh` roda a cada minuto pelo `garante-no-ar.timer`. Ele
**religa a stack**; não é um alerta.

O que ele faz, em ordem:

1. `curl` com `-m 30` em `http://127.0.0.1:8081/api/health` (web) e
   `http://127.0.0.1:8080/api/v1/health` (api). Os dois passando: remove os
   marcadores e sai. O orçamento é 30 s porque **lenta até 30 s não é fora**:
   MEDIDO 2026-12-15 (`ssh deployer@vps 'top -b -n 2 -d 3 | grep "^%Cpu"; curl -o /dev/null -w "%{time_total}\n" -m 40 http://127.0.0.1:8080/api/v1/health'`)
   a VPS estava em 95 %st e a api respondeu em 11,9 s — com um probe de 2 s o
   timer reiniciaria uma api saudável a cada 2 minutos. A espera da `api`
   pós-remediação (item 4) também dá 30 s por tentativa; as do `web` seguem com
   `-m 2`. O critério final de sucesso (item 6) usa 30 s.
2. Deploy em curso: sai sem agir (o health da `api` falha de propósito durante o
   boot). A defesa principal é o lock `/run/deploy-projeto-base.lock` (`flock`,
   §5.2) — enquanto o §5.2 não for aplicado, vale só a secundária: `pgrep -f '/deploy-projeto-base [0-9a-f]{40}$'` — o
   padrão exige o SHA em hex de 40 no fim da linha de comando, então um `vim` ou
   um `journalctl` no caminho do script não casam. **Limite:** um deploy TRAVADO
   mantém a recuperação desligada — o monitor externo (§3) ainda avisa.
3. Primeira falha de um serviço: grava
   `/run/garante-no-ar-projeto-base.falha.<web|api>` e sai. **A segunda falha
   consecutiva do mesmo serviço** age. Os marcadores são por serviço (uma falha
   do web seguida de uma da api não são consecutivas) e só saem no caminho de
   sucesso: se a remediação falhar, a próxima execução age de novo. O `/run` some
   no reboot: a 1ª falha pós-reboot só marca (~1 min de atraso).
4. Ação, se a `api` não responde — o que fazer depende do health do container
   `projeto-base-api` (`docker inspect -f '{{.State.Health.Status}}'`):
   - `starting` (boot em curso, ~155 s medidos): **só espera** o health do
     Docker, por até ~300 s (60 × 5 s). Reiniciar aqui zera o relógio do boot e
     ela nunca chega ao ar. O teto existe porque em crash-loop o
     `restart: unless-stopped` devolve o health para `starting` a cada restart,
     e sem teto o systemd mataria o unit.
   - depois do laço, reavalia: `healthy` ou ainda `starting` → não mexe;
     container ausente → `docker compose … up -d api`; `unhealthy` (o boot
     falhou) → `docker compose … restart api` — `up -d` não reinicia container
     unhealthy.

   Depois espera a `api` responder por até ~300 s de **parede**, com 30 s por
   tentativa: no boot a conexão é recusada e cada tentativa custa ~2 s (o boot
   medido de ~155 s cabe), e uma `api` saudável porém lenta passa na primeira
   tentativa em vez de gastar as 75 tentativas de 2 s.
5. `timeout 180 docker compose … up -d --no-deps web`. Sem `--no-deps` o `up`
   esperaria a `api` saudável por até ~270 s e o systemd mataria o unit no meio,
   com o `web` voltando a ficar em `Created`; o `timeout` é o teto do próprio
   `up` (pull de imagem, daemon lento). Se o `web` não responde em ~60 s,
   `docker compose … restart web` e espera mais ~120 s.
6. Sucesso = `web` **e** `api` respondendo: remove os marcadores e sai 0. Se a
   `api` não voltou, sai ≠ 0 e mantém os marcadores — o `/api/health` do web
   responde 200 sem consultar a `api`, então o `web` no ar não prova a stack no
   ar. Pior caso ~1090 s (60 s dos probes iniciais + ~1030 s da remediação) — por isso o `TimeoutStartSec=1200` do unit; o spec mede um piso desse teto a partir do que o script executa (`pnpm vitest run --root tooling/scripts garante-no-ar.spec.ts`). A conta vale com **dockerd responsivo**: `docker inspect` e `compose` sem `timeout` só têm o `TimeoutStartSec`, e com o dockerd lento (MEDIDO 2026-12-15: `ssh deployer@vps 'time docker ps'` passou de 60 s) o unit morre sem religar nada.

Todo `docker compose` do script leva `--env-file .env.production -f
docker-compose.yml -f /etc/projeto-base/docker-compose.vps.yml`, e nenhum usa
`--remove-orphans` (não apaga container descartável do operador).

O unit roda como root e executa o compose do checkout em `/srv/projeto-base` a
cada minuto. `NoNewPrivileges`, `PrivateTmp`, `ProtectHome` e
`ProtectSystem=full` limitam o estrago, mas **não edite esse diretório à mão**:
o que estiver lá é o que o root executa.

### §2.1 Instalação (root, na VPS)

```bash
cd /srv/projeto-base && git fetch origin && git checkout --detach <sha>
install -m 755 infra/vps/garante-no-ar.sh /usr/local/bin/garante-no-ar-projeto-base
install -m 644 infra/vps/garante-no-ar.service infra/vps/garante-no-ar.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now garante-no-ar.timer
```

A cópia instalada em 2026-12-15/16 é a do commit `b0817a32` — a versão anterior
à revisão do PR #231, sem as correções dela. Depois do merge, reinstale e
confira que é a do repo: `ssh deployer@vps sha256sum /usr/local/bin/garante-no-ar-projeto-base`
tem de imprimir o mesmo que `sha256sum infra/vps/garante-no-ar.sh`.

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
| Na falha | cria a label (se falta) e, se não há issue **do monitor** aberta, cria uma nova — issue aberta já é o estado, comentar a cada tick é ruído |
| Na recuperação | fecha as issues do monitor abertas, com um comentário |
| O que **não** faz | não mexe em issue de outra pessoa: só lista as de `github-actions[bot]` com a label |
| Silenciar | variável de repositório `MONITOR_HOMOLOGACAO_ATIVO=false` |
| Verificação manual | `gh workflow run monitor-homologacao.yml` |

**Limites:** o GitHub atrasa e enfileira agendados (10–30 min é comum) e os
desativa após 60 dias de repo inativo. O monitor **não** substitui o timer do
§2 — ele avisa, o timer religa.

Como reagir a uma issue `Homologação fora do ar`:

```bash
ssh deployer@vps 'systemctl status garante-no-ar.service; docker ps --filter name=projeto-base'
gh run list --workflow=monitor-homologacao.yml --limit 5
```

---

## §4. Diagnóstico

| Sintoma | Causa | O que fazer |
|---|---|---|
| 502 no site, `projeto-base-web` em `Created` | o `up -d` abortou antes de iniciar o `web` (dependência da `api` não saudável) | `cd /srv/projeto-base && docker compose --env-file .env.production -f docker-compose.yml -f /etc/projeto-base/docker-compose.vps.yml up -d --no-deps web`; ver o log da `api` |
| `dependency failed to start: container projeto-base-api is unhealthy` | o boot da `api` passou do `start_period` (240 s) | `docker logs projeto-base-api --tail 40`; o timer do §2 religa |
| Job verde, app fora do ar | o health é medido **de dentro** do container: o nginx devolve 502 com o container `healthy` (porta não publicada, `web` em `Created`) | `docker ps --filter name=projeto-base`; `docker logs projeto-base-web --tail 40` |
| `Bootstrap falhou: ALLOWED_ORIGINS` | o compose rodou **sem** `--env-file` | §1.4 de [`deploy-vps.md`](./deploy-vps.md) |
| `Permission denied (publickey)` | a chave do secret não é a de `ci-deploy-projeto-base` | `ssh-keygen -lf ~/.ssh/ci_deploy_vps.pub` e compare com o `authorized_keys` |
| `Host key verification failed` | a linha do `known_hosts` está sem o prefixo de host, ou o host foi recriado | §1.1 de [`deploy-vps.md`](./deploy-vps.md) |
| `ssh: connect to host port 22: Connection timed out` | a VPS não respondeu em 3 × 10 s — o host pode estar roubando a CPU do guest (MEDIDO 2026-12-15: 95 %st, load 46 em 2 vCPU, handshake SSH de ~40 s) | `ssh deployer@vps 'top -b -n 1'`: `%st` alto na linha `%Cpu(s)` é do provedor (migrar/redimensionar a VPS), não do repo. Conferir se o timer do §2 existe (`systemctl list-unit-files \| grep garante`): quem instala o timer é o operador, à mão (§2.1) — o script de deploy não instala —, então um deploy que não entrou **não** é o que deixa a homologação sem auto-recuperação. Re-disparar com `gh workflow run deploy.yml` **só depois do merge em `main`** — o dispatch instala o SHA de `main`, não o da branch |
| `deploy: commit <sha> nao encontrado` | o SHA não está no `origin` baixado | o workflow passa `github.sha` do push — se a branch foi reescrita, o SHA sumiu |
| `sudo: a password is required` | o `sudoers` não tem a linha, ou o script mudou de caminho | `/etc/sudoers.d/deploy-projeto-base` — o caminho tem que bater com o do `command=` |
| `sh: 1: ./node_modules/.bin/prisma: not found` | o seed subiu com `-v`, que substitui o `node_modules` da imagem | §4.2 de [`deploy-vps.md`](./deploy-vps.md) |
| `worker` com `ECONNREFUSED 127.0.0.1:6379` | falta `REDIS_URL` no `.env.production` da VPS | acrescentar `REDIS_URL=redis://redis:6379` e recriar; ver §5.1 |
| `worker` com `ECONNREFUSED 127.0.0.1:1025` | `SMTP_HOST`/`SMTP_PORT` no valor de exemplo (mailpit) | trocar por um SMTP de provedor; ver §5.1 |

---

## §5. Pendências na VPS ⏳

São mudanças na máquina, não deste repositório: o `.env.production` e o script
de deploy vivem fora do repo, e nenhum gate acusa o que falta neles.

### §5.1 `.env.production` da VPS — `REDIS_URL` ✅, `SMTP_*` ⏳

O `.env.production` da VPS é `root:root 600` e vive fora do repo: o sintoma do
que falta nele só aparece no log do `worker`.

- `REDIS_URL=redis://redis:6379` ✅ **aplicada em 2026-12-11** (medido: o
  `worker` parou de tentar `127.0.0.1:6379`; sem ela a fila de email não era
  consumida desde 2026-12-04). Backup do env antes da edição:
  `/root/.env.production.bak-20261211`.
- `SMTP_HOST`/`SMTP_PORT` ⏳ **PENDENTE na VPS**: ainda no valor de exemplo
  (`127.0.0.1:1025`, o mailpit). O `worker` consome a fila e falha com
  `connect ECONNREFUSED 127.0.0.1:1025` — nenhum email sai. Trocar por um SMTP
  de provedor (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`,
  `SMTP_FROM`).

Antes de culpar o código do email em homologação:

```bash
docker logs projeto-base-worker --tail 20
```

⚠️ Recriar a `api` **exige** um checkout com `start_period: 240s` em
`/srv/projeto-base` — conferir com `grep -n 'start_period: 240s'
docker-compose.yml` antes. Com o compose antigo, recriar a `api` reproduz a
queda (o `web` fica em `Created`).

```bash
cd /srv/projeto-base && git fetch origin && git checkout --detach <sha>
# editar o .env.production
systemctl stop garante-no-ar.timer     # a api fica ~155 s fora; não deixar o timer agir
docker compose --env-file .env.production -f docker-compose.yml \
  -f /etc/projeto-base/docker-compose.vps.yml up -d redis worker api
systemctl start garante-no-ar.timer
docker logs projeto-base-worker --tail 20   # sem ECONNREFUSED
```

### §5.2 Lock do deploy (`flock`)

> **⏳ PENDENTE na VPS.** Enquanto o script de deploy não segurar o lock, vale só
> o `pgrep` do §2.

O `/usr/local/bin/deploy-projeto-base` vive fora deste repo. Para o timer parar
de depender de um regex de argv, o deploy passa a segurar o mesmo lock que o
timer testa — o corpo do script vira `deploy-projeto-base.real` e o caminho
original vira um invólucro (o `sudoers` e o `command=` da chave continuam
apontando para o mesmo caminho):

```bash
command -v flock                      # util-linux; sem ele, não faça
mv /usr/local/bin/deploy-projeto-base /usr/local/bin/deploy-projeto-base.real
cat >/usr/local/bin/deploy-projeto-base <<'SH'
#!/bin/sh
exec 9>/run/deploy-projeto-base.lock
flock 9
exec /usr/local/bin/deploy-projeto-base.real "$@"
SH
chmod 755 /usr/local/bin/deploy-projeto-base
```

O `flock` solta sozinho quando o processo morre: não há lock órfão. O timer já
faz a parte dele — só age com o lock livre, e segura o lock enquanto remedia;
um deploy que chegar nesse meio-tempo espera.

### §5.3 `worker` sem healthcheck

> **⏳ PENDENTE.** Dono: quem mantém a VPS.

Sem healthcheck, um `worker` travado sem sair do processo fica invisível:
`restart: unless-stopped` só cobre EXIT, o timer olha web e api, e o monitor
externo só vê `/login`. A fila de email entupida (redefinição de senha inclusa)
não gera alerta. O conserto é um probe de liveness próprio do worker, ou um
alerta de profundidade da fila.

### §5.4 Marcador da guarda de teste (`docker-compose.vps.yml`)

`setupTestDatabase` **recusa** subir container de teste quando
`/etc/projeto-base/docker-compose.vps.yml` existe
(`apps/api/test/host-de-producao.ts`). Motivo e números do incidente: issue
#234. Vale para qualquer comando que passe por ela — `pnpm test:integration`,
`pnpm test:e2e`, `pnpm ci:local`.

- **A guarda falha aberta sem o marcador.** Sem o arquivo, ela não age:
  garanta que `/etc/projeto-base/docker-compose.vps.yml` existe na VPS.
  A existência **não foi medida** (2026-12-18: ssh indisponível, #229).
  Conferir: `ssh <vps> test -f /etc/projeto-base/docker-compose.vps.yml && echo ok`
- `GARANTE_NO_AR_OVERRIDE` não move a guarda: ela olha o caminho default. Se a
  VPS usa override fora dele, a guarda é inerte ali — o marcador default
  precisa existir de todo jeito.
- Escape deliberado (manutenção, com a VPS saudável):
  `TESTCONTAINERS_NA_VPS=1 pnpm test:integration`
- Sem o escape, a suíte falha na hora, com erro apontando este runbook.

---

## §6. Ver Também

- [`deploy-vps.md`](./deploy-vps.md) — o deploy na VPS, do push ao app no ar.
- [`docs/como-rodar.md`](../como-rodar.md) — o runbook canônico.
