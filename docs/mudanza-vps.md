# Mudanza de Render a un VPS (Contabo)

Qué se necesita: el VPS (Cloud VPS 4, sin Auto Backup, con **Ubuntu 24.04**), un dominio (nic.ar) y una cuenta gratis
de Cloudflare. El código y los datos guardados (suscripciones, modelos) ya están en GitHub: no se pierde nada.

## 1. Anotá las claves (antes de tocar nada)

En Render → el servicio `nubento` → **Environment**, copiá en un lugar seguro (por ejemplo, las notas protegidas del
celu) estas dos:

- `NUBENTO_GH_TOKEN`
- `NUBENTO_PRIV_CLAVE`

El secreto de los avisos al celu (`NUBENTO_PUSH_SECRETO`) lo inventa solo el script del paso 4 y queda guardado en el
VPS; no hace falta anotarlo.

No las mandes por chat ni las pegues en ningún lado más que en el script del paso 4.

## 2. Comprá el VPS y el dominio

- Contabo: Cloud VPS 4, imagen **Ubuntu 24.04**, región la más cercana a Argentina de la lista. Te llega un mail con
  la IP del servidor y la contraseña de root.
- nic.ar: registrá el dominio (por ejemplo `nubento.com.ar`).

## 3. Cloudflare (gratis) con el dominio

1. En cloudflare.com: «Add a site» → tu dominio → plan **Free**. Te da dos «nameservers».
2. En nic.ar, en tu dominio → «Delegaciones», poné esos dos nameservers. Tarda de minutos a unas horas.
3. En Cloudflare → DNS, agregá dos registros tipo **A**: nombre `@` y nombre `www`, los dos con la IP del VPS, y con
   la nubecita en **gris** («DNS only») por ahora.

## 4. Instalar Nubento en el VPS

Desde la compu (o con la app Termius en el celu), entrá al VPS: `ssh root@LA_IP` y la contraseña del mail. Después:

```bash
curl -fsSL https://raw.githubusercontent.com/aalexandergonzalez5-lab/Nubento/main/deploy/instalar.sh -o instalar.sh
bash instalar.sh
```

Te pide el dominio y las dos claves (al pegarlas no se ve nada: es normal). Instala todo, saca el certificado HTTPS
solo y al final dice «Nubento anda». Abrí `https://tu-dominio` y fijate que cargue.

La primera vez el pronóstico tarda unos minutos (lee lo guardado en GitHub o lo calcula).

## 5. Prender Cloudflare

Cuando `https://tu-dominio` ya ande: en Cloudflare → DNS pasá las dos nubecitas a **naranja** («Proxied») y en
SSL/TLS elegí **Full (strict)**. Desde ahí Cloudflare reparte las imágenes y la página y el VPS casi no trabaja.

## 6. Apagar Render

Cuando todo ande en el dominio nuevo: en Render → Settings → **Suspend** (o borrar el servicio). Ojo: si los dos
quedan prendidos, los dos mandan los avisos y llegarían repetidos.

Los que activaron avisos en `nubento.onrender.com` tienen que activarlos de nuevo en el dominio nuevo (las
suscripciones quedan atadas a la dirección de la página).

## Actualizar después

Cada vez que se sube algo nuevo a `main`, en el VPS:

```bash
bash /opt/nubento/deploy/actualizar.sh
```

## Si algo falla

- Ver qué pasa: `journalctl -u nubento -n 50`
- Reiniciar: `systemctl restart nubento`
- Cambiar una clave: `nano /etc/nubento.env` y después `systemctl restart nubento`

## Cambiar la contraseña de PRIV
`bash /opt/nubento/deploy/clave-priv.sh`: la pide dos veces, la guarda en `/etc/nubento.env` y reinicia. No hace falta la anterior.

## Dónde se guarda todo

En el disco del servidor, carpeta `/opt/nubento/datos` (fuera de git; actualizar no la toca): suscripciones y comentarios
(cifrados), alertas a mano, respaldo del SMN, corridas de los modelos, estaciones, sondeos y lluvia. No depende de GitHub.
Lo que había en la rama `datos-priv` se suma solo una vez; si GitHub no responde, se reintenta cada 5 min y mientras
tanto queda intacto allá (`<archivo>.traido` marca que ya se trajo).
