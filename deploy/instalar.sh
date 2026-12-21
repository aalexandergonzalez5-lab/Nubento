#!/usr/bin/env bash
# Instala Nubento en un VPS nuevo con Ubuntu 24.04 (por ejemplo Contabo). Se corre una sola vez, como root:
#   curl -fsSL https://raw.githubusercontent.com/aalexandergonzalez5-lab/Nubento/main/deploy/instalar.sh -o instalar.sh
#   bash instalar.sh
# Pide el dominio y las 2 claves (copialas del panel de Render → Environment). Las claves quedan solo en este servidor,
# en /etc/nubento.env (solo root puede leerlo); nunca van al repositorio.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Correlo como root (sudo bash instalar.sh)."; exit 1; }

echo "== Nubento: instalación =="
read -rp "Dominio (ej.: nubento.com.ar): " DOMINIO
[ -n "$DOMINIO" ] || { echo "Falta el dominio."; exit 1; }
pedir() { # pedir NOMBRE "explicación": lee sin mostrar lo que se escribe
  local v=""
  while [ -z "$v" ]; do read -rsp "$2: " v; echo; done
  printf '%s=%s\n' "$1" "$v" >> /etc/nubento.env.nuevo
}
umask 077
: > /etc/nubento.env.nuevo
pedir NUBENTO_GH_TOKEN "NUBENTO_GH_TOKEN"
pedir NUBENTO_PRIV_CLAVE "NUBENTO_PRIV_CLAVE"
# El secreto de los avisos al celu se inventa acá (al azar) y no hace falta anotarlo: queda en /etc/nubento.env.
# Si se borra o cambia, los que activaron avisos tienen que volver a activarlos.
grep -q '^NUBENTO_PUSH_SECRETO=' /etc/nubento.env 2>/dev/null && grep '^NUBENTO_PUSH_SECRETO=' /etc/nubento.env >> /etc/nubento.env.nuevo \
  || echo "NUBENTO_PUSH_SECRETO=$(head -c 32 /dev/urandom | base64 | tr -d '/+=\n')" >> /etc/nubento.env.nuevo
# Clave de Weather Underground (opcional): si ya estaba, se conserva.
grep '^NUBENTO_WU_KEY=' /etc/nubento.env 2>/dev/null >> /etc/nubento.env.nuevo || true
{ echo "NUBENTO_URL=https://$DOMINIO"; echo "PORT=8787"; echo "NODE_ENV=production"; } >> /etc/nubento.env.nuevo
mv /etc/nubento.env.nuevo /etc/nubento.env
chmod 600 /etc/nubento.env
umask 022

echo "== Programas (Node 22, Caddy para el HTTPS, firewall) =="
apt-get update -y
apt-get install -y curl git ufw debian-keyring debian-archive-keyring apt-transport-https gnupg
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
apt-get update -y && apt-get install -y caddy

echo "== Nubento =="
id nubento >/dev/null 2>&1 || useradd --system --home /opt/nubento --shell /usr/sbin/nologin nubento
if [ ! -d /opt/nubento/.git ]; then git clone https://github.com/aalexandergonzalez5-lab/Nubento.git /opt/nubento; fi
chown -R nubento:nubento /opt/nubento
sudo -u nubento -H bash -c 'cd /opt/nubento && git pull --ff-only && npm ci && npm run build'

cat > /etc/systemd/system/nubento.service <<UNIT
[Unit]
Description=Nubento
After=network-online.target
Wants=network-online.target

[Service]
User=nubento
WorkingDirectory=/opt/nubento
EnvironmentFile=/etc/nubento.env
ExecStart=/usr/bin/node server/index.ts
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/caddy/Caddyfile <<CADDY
$DOMINIO, www.$DOMINIO {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8787
}
CADDY

ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
systemctl daemon-reload
systemctl enable --now nubento
systemctl restart caddy
sleep 5
curl -fsS http://127.0.0.1:8787/api/health >/dev/null && echo "Nubento anda. Abrí https://$DOMINIO" || echo "Nubento no respondió: mirá 'journalctl -u nubento -n 50'."
