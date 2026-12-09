#!/usr/bin/env bash
set -euo pipefail

apk=$1
package=app.slovnik.dictionary
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

check_home() {
  adb shell am force-stop "$package"
  adb shell am start -W -n "$package/.MainActivity" | tee "$scratch/start"
  grep -Fq 'Status: ok' "$scratch/start"
  for _ in {1..12}; do
    adb shell rm -f /sdcard/lexicon-smoke.xml
    if adb shell uiautomator dump --compressed /sdcard/lexicon-smoke.xml >/dev/null 2>&1 &&
       adb exec-out cat /sdcard/lexicon-smoke.xml > "$scratch/window.xml" &&
       grep -Fq 'Лексикон' "$scratch/window.xml" &&
       grep -Fq 'Найти слово' "$scratch/window.xml" &&
       grep -Fq 'Анг → Анг' "$scratch/window.xml" &&
       grep -Fq 'Наборы карточек' "$scratch/window.xml"; then
      return
    fi
    sleep 2
  done
  adb logcat -d -s AndroidRuntime ReactNativeJS
  return 1
}

adb install --no-streaming "$apk"
check_home
adb uninstall "$package"

baseline="$scratch/v1.1.0.apk"
curl --fail --silent --show-error --location --retry 3 \
  https://github.com/BogdanAn18/thinker-dictionary/releases/download/v1.1.0/lexicon-android.apk \
  --output "$baseline"
echo "4f93fe2ecdf34dc806cdc1a80fa355ea18866a5e6ff454d00d3678084217b831  $baseline" | sha256sum -c
if adb install --no-streaming "$baseline"; then
  adb install --no-streaming -r "$apk"
  check_home
else
  echo '::warning::The old APK was rejected on the emulator. The clean install of the new APK passed.'
fi
