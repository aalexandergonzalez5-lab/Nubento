#!/usr/bin/env bash
# Prende la comunidad (cuentas, gente en el mapa y chat): guarda la clave de Brevo, que manda el código para entrar (gratis: 300 correos por día).
# Como root: bash /opt/nubento/deploy/correo.sh     Para apagarla (no borra las cuentas): bash /opt/nubento/deploy/correo.sh apagar
set -euo pipefail
ENV=/etc/nubento.env
[ -w "$ENV" ] || { echo "No puedo escribir en $ENV. Correlo como root."; exit 1; }
NUEVO="$(mktemp "$ENV.XXXXXX")" # nace con permiso solo para root
trap 'rm -f "$NUEVO"' EXIT
grep -vE '^NUBENTO_CORREO_(CLAVE|DE)=' "$ENV" > "$NUEVO" || true
[ -z "$(tail -c1 "$NUEVO")" ] || echo >> "$NUEVO"

if [ "${1:-}" != apagar ]; then
  read -rp "Correo que va a mandar los códigos (por ejemplo hola@nubento.online): " DE
  DE="${DE//[[:space:]]/}"
  [[ "$DE" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "Eso no parece un correo. No cambié nada."; exit 1; }
  read -rp "Tu correo, para mandarte una prueba: " PARA
  PARA="${PARA//[[:space:]]/}"
  [[ "$PARA" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "Eso no parece un correo. No cambié nada."; exit 1; }
  echo "Ahora pegá la clave de la API de Brevo (empieza con xkeysib-). Mientras pegás no se ve nada: es normal."
  read -rsp "Clave: " CLAVE; echo
  CLAVE="${CLAVE//[[:space:]]/}"
  [[ "$CLAVE" =~ ^xkeysib-[A-Za-z0-9-]{20,}$ ]] || { echo "Esa no parece la clave de la API (la de SMTP no sirve). No cambié nada."; exit 1; }
  echo "Mandando la prueba…"
  # La clave va por la entrada de curl: así no aparece en la lista de procesos.
  R="$(printf 'header = "api-key: %s"\n' "$CLAVE" | curl -sS -m 30 -K - -H 'Content-Type: application/json' -w '\n%{http_code}' \
    -d "{\"sender\":{\"name\":\"Nubento\",\"email\":\"$DE\"},\"to\":[{\"email\":\"$PARA\"}],\"subject\":\"Prueba de Nubento\",\"textContent\":\"Si te llegó esto, el correo de Nubento anda.\"}" https://api.brevo.com/v3/smtp/email)" || { echo "No me pude conectar con Brevo. No cambié nada."; exit 1; }
  if [ "${R##*$'\n'}" != 201 ]; then
    echo "Brevo no aceptó la prueba (código ${R##*$'\n'}). No cambié nada. Dijo:"
    head -c 400 <<< "${R%$'\n'*}"; echo; exit 1
  fi
  printf 'NUBENTO_CORREO_CLAVE=%s\nNUBENTO_CORREO_DE=%s\n' "$CLAVE" "$DE" >> "$NUEVO"
fi
mv "$NUEVO" "$ENV"
systemctl restart nubento
for _ in $(seq 1 20); do
  sleep 2
  if curl -fsS http://127.0.0.1:8787/api/health > /dev/null 2>&1; then
    [ "${1:-}" = apagar ] && { echo "Listo: la comunidad quedó apagada."; exit 0; }
    curl -fsS http://127.0.0.1:8787/api/comunidad/estado | grep -q '"prendida":true' && echo "Listo: la comunidad está prendida. Fijate si te llegó el correo de prueba (mirá también en no deseado)." || echo "La clave quedó guardada, pero la comunidad no prendió: journalctl -u nubento -n 50"
    exit 0
  fi
done
echo "Se guardó, pero Nubento no respondió: journalctl -u nubento -n 50"
exit 1
