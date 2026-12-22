#!/usr/bin/env bash
# Cambia la contraseña de PRIV. Como root: bash /opt/nubento/deploy/clave-priv.sh
# No hace falta saber la anterior. Lo demás de /etc/nubento.env (token, secreto de los avisos) no se toca.
set -euo pipefail
ENV="${1:-/etc/nubento.env}"
[ -w "$ENV" ] || { echo "No puedo escribir en $ENV. Correlo como root."; exit 1; }

echo "Contraseña nueva de PRIV: 12 caracteres o más, solo letras sin acento, números, punto o guiones."
echo "Mientras escribís no se ve nada: es normal."
while true; do
  read -rsp "Contraseña nueva: " A; echo
  # Otros símbolos (comillas, barras, #) los interpreta el servidor al leer el archivo y la clave quedaría distinta.
  if ! LC_ALL=C grep -qE '^[A-Za-z0-9._-]{12,}$' <<< "$A"; then echo "Es muy corta o tiene un símbolo o espacio que no va. Probá otra."; continue; fi
  read -rsp "Repetila: " B; echo
  [ "$A" = "$B" ] && break
  echo "No coinciden. Empezá de nuevo."
done

NUEVO="$(mktemp "$ENV.XXXXXX")" # nace con permiso solo para root
trap 'rm -f "$NUEVO"' EXIT
grep -vE '^NUBENTO_(PRIV|EDITOR)_CLAVE=' "$ENV" > "$NUEVO" || true
[ -z "$(tail -c1 "$NUEVO")" ] || echo >> "$NUEVO"
printf 'NUBENTO_PRIV_CLAVE=%s\n' "$A" >> "$NUEVO"
mv "$NUEVO" "$ENV"

[ "$ENV" = /etc/nubento.env ] || { echo "Listo ($ENV)."; exit 0; }
systemctl restart nubento
for _ in $(seq 1 20); do
  sleep 2
  if curl -fsS http://127.0.0.1:8787/api/priv/estado 2>/dev/null | grep -q '"habilitado":true'; then
    echo "Listo: la contraseña de PRIV ya es la nueva."; exit 0
  fi
done
echo "La contraseña se guardó, pero Nubento no respondió: journalctl -u nubento -n 50"
exit 1
