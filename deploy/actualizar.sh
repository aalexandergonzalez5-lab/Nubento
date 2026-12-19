#!/usr/bin/env bash
# Baja la última versión de main, la arma y reinicia Nubento. Como root: bash /opt/nubento/deploy/actualizar.sh
set -euo pipefail
sudo -u nubento -H bash -c 'cd /opt/nubento && git pull --ff-only && npm ci && npm run build'
systemctl restart nubento
sleep 5
curl -fsS http://127.0.0.1:8787/api/health >/dev/null && echo "Actualizado y andando." || echo "No respondió: journalctl -u nubento -n 50"
