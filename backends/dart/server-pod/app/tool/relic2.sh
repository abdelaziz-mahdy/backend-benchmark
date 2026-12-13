#!/bin/sh
# Builds the Relic 2.0.1 variants of the Serverpod benchmark (see
# backend.yaml). Serverpod 4.1.2 pins relic 2.0.0-rc.4 and serves through
# relic_io; these variants move it to the Relic 2.0.1 release (the native
# one stays on Serverpod 4.1.2 for comparison, though the app is on a newer
# Serverpod that serves through relic_native by default):
#   relic-2.0.1         relic, relic_core and relic_io overridden to 2.0.1
#   relic-native-2.0.1  the same, plus Serverpod patched to start Relic's
#                       native adapter (app.serveNative) instead of
#                       app.serve: Serverpod has no option to choose it.
# Relic 2.0.1 ships the drain fix that the earlier native-fixed variants
# patched in, so there is no separate fixed variant any more.
# Any other variant leaves the app untouched.
set -eu
variant="$1"
case "$variant" in
  relic-2.0.1 | relic-native-2.0.1) ;;
  *) exit 0 ;;
esac
cat >> pubspec.yaml <<'YAML'

dependency_overrides:
  relic: 2.0.1
  relic_core: 2.0.1
  relic_io: 2.0.1
YAML
if [ "$variant" != relic-2.0.1 ]; then
  # Vendor the pinned Serverpod and patch its server start.
  sed -i 's/^  serverpod: .*/  serverpod: 4.1.2/' pubspec.yaml
  rm -f pubspec.lock
  dart pub get
  src="${PUB_CACHE:-$HOME/.pub-cache}/hosted/pub.dev/serverpod-4.1.2"
  mkdir -p vendor && cp -R "$src" vendor/serverpod
  f=vendor/serverpod/lib/src/server/server.dart
  perl -0pi -e "s/final server = await _app\.serve\(\s*address: io\.InternetAddress\.anyIPv6,\s*port: port,\s*securityContext: _securityContext,\s*\);/\/\/ Benchmark patch: relic_native instead of relic_io.\n      final server = await _app.serveNative(\n        address: io.InternetAddress.anyIPv4,\n        port: port,\n      );/" "$f"
  grep -q "_app.serveNative(" "$f" || { echo "relic2.sh: serve() call not found in $f" >&2; exit 1; }
  perl -0pi -e "s/(import 'package:serverpod\/serverpod.dart';)/\$1\nimport 'package:relic_native\/relic_native.dart';/" "$f"
  perl -0pi -e "s/  relic: 2\.0\.0-rc\.4/  relic: 2.0.1\n  relic_native: 2.0.1/" vendor/serverpod/pubspec.yaml
  grep -q "relic_native: 2.0.1" vendor/serverpod/pubspec.yaml || { echo "relic2.sh: relic pin not found" >&2; exit 1; }
  cat >> pubspec.yaml <<'YAML'
  serverpod:
    path: vendor/serverpod
YAML
  printf '  relic_native: 2.0.1\n' >> pubspec.yaml
fi
rm -f pubspec.lock
