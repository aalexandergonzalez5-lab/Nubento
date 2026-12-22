#!/usr/bin/env bash
# Búsqueda de Nubi en Wikipedia (solo meteorología y astronomía). NASA y AEMET andan solas, sin esto. Como root:
#   bash /opt/nubento/deploy/wikipedia.sh           prueba NASA, AEMET y Wikipedia, sin cambiar nada
#   bash /opt/nubento/deploy/wikipedia.sh prender   la prende
#   bash /opt/nubento/deploy/wikipedia.sh apagar    la apaga
set -euo pipefail
ENV=${NUBENTO_ENV:-/etc/nubento.env}
case "${1:-probar}" in
  probar) cd "$(dirname "$0")/.." && exec node --no-warnings server/probar-wikipedia.ts ;;
  prender | apagar) ;;
  *) echo "Usá: probar, prender o apagar"; exit 1 ;;
esac
sed -i '/^NUBENTO_WIKIPEDIA=/d' "$ENV"
if [ "$1" = prender ]; then
  # Por si el archivo no termina en un renglón nuevo.
  [ -s "$ENV" ] && [ -n "$(tail -c1 "$ENV")" ] && echo >> "$ENV"
  echo 'NUBENTO_WIKIPEDIA=si' >> "$ENV"
fi
systemctl restart nubento
echo "Listo: la búsqueda quedó $([ "$1" = prender ] && echo prendida || echo apagada)."
