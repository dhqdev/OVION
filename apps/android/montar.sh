#!/bin/bash
#
# Monta os apps Android do Ovion:
#   OvionTV.apk  TV Box, Android TV, Google TV e Fire TV (modo TV, controle remoto)
#   Ovion.apk    celulares e tablets Android
# Precisa de JDK 17 e do Android SDK (o GitHub Actions já tem os dois). Baixa o Gradle se faltar.
#
#   apps/android/montar.sh [pasta-de-saida]      (padrão: public/apps)
#
# OVION_URL troca o endereço que o app abre (padrão: https://ovion.tekvosoft.com/).
# Assinatura: OVION_APK_CHAVE_B64 (o .jks em base64, alias "ovion") e OVION_APK_SENHA, que no
# GitHub vêm dos secrets de mesmo nome. Sem eles, o APK sai com uma chave provisória feita na hora:
# instala normalmente, mas a próxima versão só entra depois de desinstalar a anterior. Com a
# chave fixa, a TV aceita a atualização por cima. Como o app abre o site, quase nunca é preciso
# reinstalar: as novidades do Ovion chegam pelo próprio site.
set -euo pipefail
cd "$(dirname "$0")"
SAIDA="$(cd ../.. && mkdir -p "${1:-public/apps}" && cd "${1:-public/apps}" && pwd)"
GRADLE_VERSAO=8.11.1
if [ -n "${JAVA_HOME_17_X64:-}" ]; then export JAVA_HOME="$JAVA_HOME_17_X64"; fi
GRADLE="gradle"
if ! command -v gradle >/dev/null || ! gradle --version 2>/dev/null | grep -q "Gradle $GRADLE_VERSAO"; then
  PASTA="${RUNNER_TEMP:-/tmp}/gradle-$GRADLE_VERSAO"
  if [ ! -x "$PASTA/bin/gradle" ]; then
    curl -fsSL "https://services.gradle.org/distributions/gradle-$GRADLE_VERSAO-bin.zip" -o /tmp/gradle.zip
    unzip -qo /tmp/gradle.zip -d "${RUNNER_TEMP:-/tmp}"
  fi
  GRADLE="$PASTA/bin/gradle"
fi
CHAVES="$(mktemp -d)"; trap 'rm -rf "$CHAVES"' EXIT
if [ -n "${OVION_APK_CHAVE_B64:-}" ] && [ -n "${OVION_APK_SENHA:-}" ]; then
  printf '%s' "$OVION_APK_CHAVE_B64" | base64 -d > "$CHAVES/ovion-tv.jks"
else
  echo "    (sem OVION_APK_CHAVE_B64/OVION_APK_SENHA: assinando com chave provisória)"
  OVION_APK_SENHA="provisoria-$(date +%s)$RANDOM"
  keytool -genkeypair -keystore "$CHAVES/ovion-tv.jks" -alias ovion -keyalg RSA -keysize 2048 \
    -validity 20000 -storepass "$OVION_APK_SENHA" -keypass "$OVION_APK_SENHA" -dname "CN=Ovion TV, O=Ovion, C=BR" >/dev/null 2>&1
fi
export OVION_APK_CHAVE="$CHAVES/ovion-tv.jks" OVION_APK_SENHA
ARGS=()
[ -n "${OVION_URL:-}" ] && ARGS+=("-PovionUrl=$OVION_URL")
"$GRADLE" --no-daemon -q assembleRelease "${ARGS[@]}"
cp app/build/outputs/apk/tv/release/app-tv-release.apk "$SAIDA/OvionTV.apk"
cp app/build/outputs/apk/celular/release/app-celular-release.apk "$SAIDA/Ovion.apk"
echo "==> $SAIDA/OvionTV.apk e $SAIDA/Ovion.apk"
