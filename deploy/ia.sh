#!/usr/bin/env bash
# Prende las preguntas libres de Nubi con Cloudflare Workers AI (plan gratis). Como root: bash /opt/nubento/deploy/ia.sh
# Prueba la clave antes de guardarla en /etc/nubento.env (solo root). Para apagarlas: bash /opt/nubento/deploy/ia.sh apagar
set -euo pipefail
ENV=/etc/nubento.env
MODELO='@cf/openai/gpt-oss-20b'
[ -w "$ENV" ] || { echo "No puedo escribir en $ENV. Correlo como root."; exit 1; }
NUEVO="$(mktemp "$ENV.XXXXXX")" # nace con permiso solo para root
trap 'rm -f "$NUEVO"' EXIT
grep -vE '^NUBENTO_IA_(URL|CLAVE|MODELO)=' "$ENV" > "$NUEVO" || true
[ -z "$(tail -c1 "$NUEVO")" ] || echo >> "$NUEVO"

if [ "${1:-}" != apagar ]; then
  read -rp "Account ID de Cloudflare (32 letras y números): " CUENTA
  CUENTA="${CUENTA//[[:space:]]/}"
  [[ "$CUENTA" =~ ^[0-9a-f]{32}$ ]] || { echo "Eso no parece un Account ID. No cambié nada."; exit 1; }
  echo "Ahora pegá el token. Mientras pegás no se ve nada: es normal."
  read -rsp "Token: " CLAVE; echo
  CLAVE="${CLAVE//[[:space:]]/}"
  [[ "$CLAVE" =~ ^[A-Za-z0-9_-]{20,}$ ]] || { echo "Eso no parece un token. No cambié nada."; exit 1; }
  URL="https://api.cloudflare.com/client/v4/accounts/$CUENTA/ai/v1"
  echo "Probando…"
  # La clave va por la entrada de curl: así no aparece en la lista de procesos.
  R="$(printf 'header = "Authorization: Bearer %s"\n' "$CLAVE" | curl -sS -m 60 -K - -H 'Content-Type: application/json' -w '\n%{http_code}' \
    -d "{\"model\":\"$MODELO\",\"max_tokens\":300,\"messages\":[{\"role\":\"user\",\"content\":\"Decí hola en una palabra.\"}]}" "$URL/chat/completions")" || { echo "No me pude conectar con Cloudflare. No cambié nada."; exit 1; }
  if [ "${R##*$'\n'}" != 200 ] || ! grep -q '"choices"' <<< "$R"; then
    echo "Cloudflare no aceptó la prueba (código ${R##*$'\n'}). No cambié nada. Dijo:"
    head -c 400 <<< "${R%$'\n'*}"; echo; exit 1
  fi
  printf 'NUBENTO_IA_URL=%s\nNUBENTO_IA_CLAVE=%s\nNUBENTO_IA_MODELO=%s\n' "$URL" "$CLAVE" "$MODELO" >> "$NUEVO"
fi
mv "$NUEVO" "$ENV"
systemctl restart nubento
for _ in $(seq 1 20); do
  sleep 2
  if curl -fsS http://127.0.0.1:8787/api/health > /dev/null 2>&1; then
    [ "${1:-}" = apagar ] && echo "Listo: las preguntas libres quedaron apagadas." || echo "Listo: ya le podés escribir a Nubi en la pantalla de inicio."
    exit 0
  fi
done
echo "Se guardó, pero Nubento no respondió: journalctl -u nubento -n 50"
exit 1
