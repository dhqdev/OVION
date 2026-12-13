#!/bin/bash
#
# Monta os apps do Ovion que o site serve em /apps/:
#   OvionTV-Samsung.wgt  (Samsung, Tizen)
#   OvionTV-LG.ipk       (LG, webOS)
#   OvionTV.apk          (TV Box, Android TV, Google TV, Fire TV)  } se houver JDK 17 +
#   Ovion.apk            (celulares e tablets Android)            } Android SDK
#
# Todos abrem o próprio Ovion (o mesmo site do notebook); nas TVs, em modo TV (escala de TV e
# controle remoto). Nada de código antigo dentro do pacote: cada atualização do site chega sozinha.
# Os de computador (Windows, Mac, Linux) são montados à parte: .github/workflows/atualizar.yml.
#
#   scripts/montar_apps.sh [pasta-de-saida]      (padrão: public/apps)
#
# OVION_URL troca o endereço que os apps abrem (padrão: https://ovion.tekvosoft.com/).
# OVION_SEM_APK=1 pula o APK. O .wgt sai sem assinatura: a Samsung só instala depois de assinado
# com o certificado da TV (Tizen Studio), como em qualquer app fora da loja.
set -euo pipefail
cd "$(dirname "$0")/.."
RAIZ="$(pwd)"
SAIDA="${1:-public/apps}"
mkdir -p "$SAIDA"; SAIDA="$(cd "$SAIDA" && pwd)"
URL="${OVION_URL:-https://ovion.tekvosoft.com/}"
case "$URL" in */) ;; *) URL="$URL/" ;; esac
HOST="$(printf '%s' "$URL" | sed -E 's#^https?://([^/]+).*#\1#')"
VERSAO="$(node -p "require('./package.json').version")"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

casca() { # casca <marca> <pasta>
  mkdir -p "$2"
  sed -e "s#%MARCA%#$1#" -e "s#%OVION_URL%#$URL#" tv/comum/index.html > "$2/index.html"
  cp tv/comum/abrir.js "$2/"
}

echo "==> Samsung (Tizen): OvionTV-Samsung.wgt"
T="$TMP/tizen"; casca tizen "$T"
sed -e "s/%VERSAO%/$VERSAO/" -e "s#%OVION_HOST%#$HOST#" tv/tizen/config.xml > "$T/config.xml"
cp tv/tizen/icon.png "$T/"
rm -f "$SAIDA/OvionTV-Samsung.wgt"
(cd "$T" && zip -qrX "$SAIDA/OvionTV-Samsung.wgt" .)

echo "==> LG (webOS): OvionTV-LG.ipk"
ID="com.ovion.tv"
L="$TMP/webos"; D="$L/data/usr/palm/applications/$ID"; casca webos "$D"
sed "s/%VERSAO%/$VERSAO/" tv/webos/appinfo.json > "$D/appinfo.json"
cp tv/webos/icon.png tv/webos/largeIcon.png tv/webos/splash.png "$D/"
mkdir -p "$L/data/usr/palm/packages/$ID" "$L/control"
printf '{"app":"%s","id":"%s","loc_name":"Ovion","vendor":"Ovion","version":"%s"}\n' "$ID" "$ID" "$VERSAO" \
  > "$L/data/usr/palm/packages/$ID/packageinfo.json"
TAMANHO="$(du -sk "$L/data" | cut -f1)"
cat > "$L/control/control" <<CONTROLE
Package: $ID
Version: $VERSAO
Section: misc
Priority: optional
Architecture: all
Installed-Size: $TAMANHO
Maintainer: Ovion
Description: Ovion
webOS-Package-Format-Version: 2
webOS-Packager-Version: x.y.x
CONTROLE
printf '2.0\n' > "$L/debian-binary"
(cd "$L/control" && tar --owner=0 --group=0 -czf ../control.tar.gz ./control)
(cd "$L/data" && tar --owner=0 --group=0 -czf ../data.tar.gz ./usr)
rm -f "$SAIDA/OvionTV-LG.ipk"
(cd "$L" && ar rc "$SAIDA/OvionTV-LG.ipk" debian-binary control.tar.gz data.tar.gz)

if [ -z "${OVION_SEM_APK:-}" ]; then
  echo "==> Android: OvionTV.apk (TV Box, Android TV, Fire TV) e Ovion.apk (celular)"
  OVION_URL="$URL" bash "$RAIZ/apps/android/montar.sh" "$SAIDA"
fi
ls -la "$SAIDA"
