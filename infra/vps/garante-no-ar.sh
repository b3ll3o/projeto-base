#!/usr/bin/env bash
# Religa a stack de homologação quando o health cai. Roda a cada minuto pelo
# timer systemd `garante-no-ar.timer` (ver docs/runbooks/deploy-vps-monitoramento.md).
#
# O incidente de 2026-12-09: o `compose up -d` abortou, o `web` ficou em
# `Created` e o nginx devolveu 502 por ~2 dias — nada religou a stack.
set -uo pipefail

APP_DIR="${GARANTE_NO_AR_DIR:-/srv/projeto-base}"
OVERRIDE="${GARANTE_NO_AR_OVERRIDE:-/etc/projeto-base/docker-compose.vps.yml}"
# O `/api/health` do web responde 200 sem consultar a api: prova só o WEB.
# A api tem o seu próprio probe logo abaixo.
WEB_URL="${GARANTE_NO_AR_WEB_URL:-http://127.0.0.1:8081/api/health}"
API_URL="${GARANTE_NO_AR_API_URL:-http://127.0.0.1:8080/api/v1/health}"
CONTAINER_API="${GARANTE_NO_AR_CONTAINER_API:-projeto-base-api}"
# Um marcador por serviço: uma falha do web seguida de uma da api não são
# "consecutivas". O `/run` some no reboot: a 1ª falha pós-reboot só marca (~1 min).
MARCADOR="${GARANTE_NO_AR_MARCADOR:-/run/garante-no-ar-projeto-base.falha}"
# Lock que o script de deploy segura enquanto roda (receita no §5 do runbook).
# O `flock` solta sozinho quando o processo morre: não existe lock órfão.
LOCK="${GARANTE_NO_AR_LOCK:-/run/deploy-projeto-base.lock}"

saude() { curl -fsS -m "${2:-2}" -o /dev/null "$1"; }
compose() { docker compose --env-file .env.production -f docker-compose.yml -f "$OVERRIDE" "$@"; }
estadoDaApi() { docker inspect -f '{{.State.Health.Status}}' "$CONTAINER_API" 2>/dev/null; }
# Espera até `teto` s de parede, cada tentativa com `orcamento` s de curl. O
# relógio decide: no boot a conexão é recusada e cada tentativa custa só o
# `sleep`, então o teto inteiro é tolerado; uma api que aceita a conexão e nunca
# responde para no teto + um curl — o que o `.service` precisa para não matar o
# unit no meio. `date` é o relógio que o spec controla; `$SECONDS` (monotônico) é
# o teto que não anda para trás quando o NTP ajusta o relógio da VPS.
espera() {
  local url="$1" teto="$2" orcamento="${3:-2}" fim inicio=$SECONDS
  fim=$(( $(date +%s || echo 0) + teto ))
  while [ "$(date +%s)" -lt "$fim" ] && [ "$SECONDS" -lt "$((inicio + teto))" ]; do
    saude "$url" "$orcamento" && return 0
    sleep 2
  done
  return 1
}
# 0 = é a segunda falha consecutiva (o marcador já existia); 1 = a primeira.
segundaFalha() {
  [ -f "$1" ] && return 0
  : >"$1"
  return 1
}
falha() {
  echo "[garante-no-ar] $1 falhou" >&2
  exit 1
}
# Sem `date` a espera não tem relógio e desistiria sem sondar: falha alto.
command -v date >/dev/null || {
  echo "[garante-no-ar] date ausente" >&2
  exit 1
}

web_ok=1
api_ok=1
# 30 s no probe que DECIDE AGIR e no critério final de sucesso: MEDIDO 2026-12-15,
# com a VPS em 95 %st a api respondeu em 11,9 s e o `-m 2` reiniciaria uma api
# saudável a cada 2 minutos.
saude "$WEB_URL" 30 || web_ok=0
saude "$API_URL" 30 || api_ok=0
if [ "$web_ok" = 1 ] && [ "$api_ok" = 1 ]; then
  rm -f "$MARCADOR".web "$MARCADOR".api
  exit 0
fi

# O health da api falha de propósito durante o boot num deploy: não disputar com ele.
# O lock é a defesa principal — o deploy segura o mesmo arquivo (receita no §5 do
# runbook) e este script só age com ele livre. O `pgrep` é a secundária, e exige o
# SHA (hex de 40) no fim da linha de comando: um `vim` ou um `journalctl` no
# caminho do script não casam. Limite: um deploy TRAVADO mantém a recuperação
# desligada — o monitor externo ainda avisa.
if command -v flock >/dev/null; then
  if ! exec 9>"$LOCK"; then
    echo "[garante-no-ar] nao consegui abrir o lock $LOCK" >&2
    exit 1
  fi
  flock -n 9 || {
    echo "[garante-no-ar] deploy em curso (lock) — nada a fazer"
    exit 0
  }
fi
if pgrep -f '/deploy-projeto-base [0-9a-f]{40}$' >/dev/null; then
  echo "[garante-no-ar] deploy em curso (pgrep) — nada a fazer"
  exit 0
fi

# Uma falha isolada não age; a segunda consecutiva do MESMO serviço sim. O
# marcador só sai no caminho de sucesso: se a remediação falhar, a próxima
# execução age de novo.
agir_web=0
agir_api=0
[ "$web_ok" = 1 ] || { segundaFalha "$MARCADOR".web && agir_web=1; }
[ "$api_ok" = 1 ] || { segundaFalha "$MARCADOR".api && agir_api=1; }
if [ "$agir_web" = 0 ] && [ "$agir_api" = 0 ]; then
  echo "[garante-no-ar] health falhou — aguardando a segunda falha consecutiva"
  exit 0
fi

cd "$APP_DIR" || {
  echo "[garante-no-ar] APP_DIR invalido: $APP_DIR" >&2
  exit 1
}

if [ "$agir_api" = 1 ]; then
  # `starting`: a api está em boot (migrate + prepara-papeis, ~155 s medidos).
  # Reiniciar aqui zera o relógio do boot e ela nunca chega ao ar. O laço tem
  # teto (~300 s): em crash-loop (`restart: unless-stopped`) cada restart
  # devolve o health para `starting`, e sem teto o systemd mataria o unit.
  for i in $(seq 1 60); do
    [ "$(estadoDaApi)" = starting ] || break
    [ "$i" = 1 ] && echo "[garante-no-ar] api em boot — esperando o health do Docker"
    sleep 5
  done
  case "$(estadoDaApi)" in
    # Ainda em boot depois do teto, ou no ar: não reinicia.
    starting | healthy) ;;
    # Sem container: `restart` não sobe o que não existe.
    '') compose up -d api || falha "compose up -d api" ;;
    # `up -d` não reinicia container unhealthy; por isso o `restart` explícito.
    *) compose restart api || falha "compose restart api" ;;
  esac
  espera "$API_URL" 300 30 || echo "[garante-no-ar] api NAO voltou em ~300s" >&2
fi

# `--no-deps`: sem ele o `up -d web` espera a `api` ficar saudável (até ~270 s)
# e o systemd mata o unit no meio — o `web` voltaria a ficar em `Created`.
# `timeout`: o compose é chamado direto (o `timeout` não chama função de shell).
timeout 180 docker compose --env-file .env.production -f docker-compose.yml -f "$OVERRIDE" up -d --no-deps web ||
  falha "compose up -d web"
espera "$WEB_URL" 60 || compose restart web || falha "compose restart web"
# Sucesso é a stack inteira no ar: o `/api/health` do web responde 200 sem a api.
if espera "$WEB_URL" 120 && saude "$API_URL" 30; then
  rm -f "$MARCADOR".web "$MARCADOR".api
  echo "[garante-no-ar] stack religada"
  exit 0
fi
echo "[garante-no-ar] stack NAO voltou" >&2
exit 1
