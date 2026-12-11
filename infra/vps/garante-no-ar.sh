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
MARCADOR="${GARANTE_NO_AR_MARCADOR:-/run/garante-no-ar-projeto-base.falha}"

# `-m 2`: cada tentativa custa até 2 s de curl + 2 s de sleep, então `espera … 75`
# é ~300 s de parede — o teto que o `.service` precisa para não matar o unit no meio.
saude() { curl -fsS -m 2 -o /dev/null "$1"; }
compose() { docker compose --env-file .env.production -f docker-compose.yml -f "$OVERRIDE" "$@"; }
espera() {
  local url="$1" tentativas="$2" i
  for i in $(seq 1 "$tentativas"); do
    saude "$url" && return 0
    sleep 2
  done
  return 1
}

if saude "$WEB_URL" && saude "$API_URL"; then
  rm -f "$MARCADOR"
  exit 0
fi

# O health da api falha de propósito durante o boot num deploy: não disputar com ele.
# O padrão exige o SHA (hex de 40) no fim da linha de comando, então um `vim` ou
# um `journalctl` no caminho do script não casam. Limite: um deploy TRAVADO
# mantém a recuperação desligada — o monitor externo ainda avisa.
if pgrep -f '/deploy-projeto-base [0-9a-f]{40}$' >/dev/null; then
  echo "[garante-no-ar] deploy em curso — nada a fazer"
  exit 0
fi

# Uma falha isolada não age; a segunda consecutiva sim. O marcador só sai no
# caminho de sucesso: se a remediação falhar, a próxima execução age de novo.
if [ ! -f "$MARCADOR" ]; then
  : >"$MARCADOR"
  echo "[garante-no-ar] health falhou — aguardando a segunda falha consecutiva"
  exit 0
fi

cd "$APP_DIR" || {
  echo "[garante-no-ar] APP_DIR invalido: $APP_DIR" >&2
  exit 1
}
# `up -d` não reinicia container unhealthy; por isso o `restart` explícito.
if ! saude "$API_URL"; then
  compose restart api
  espera "$API_URL" 75 || echo "[garante-no-ar] api NAO voltou em ~300s" >&2
fi
# `timeout`: sem ele, o `up -d web` espera a `api` ficar saudável sem limite e
# o systemd mata o unit no meio — o `web` voltaria a ficar em `Created`.
timeout 180 docker compose --env-file .env.production -f docker-compose.yml -f "$OVERRIDE" up -d web
espera "$WEB_URL" 15 || compose restart web
if espera "$WEB_URL" 30; then
  rm -f "$MARCADOR"
  echo "[garante-no-ar] stack religada"
  exit 0
fi
echo "[garante-no-ar] web NAO voltou" >&2
exit 1
