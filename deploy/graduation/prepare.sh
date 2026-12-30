#!/usr/bin/env bash
# Builds from the repository. For a compiled package only init.sh is necessary.
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ -e dist || -e app.jar ]]; then
  echo '本目录已有编译产物。请先另存，或使用新的工作目录。' >&2
  exit 2
fi
(cd ../../backend && mvn -B clean package)
(cd ../../frontend && npm ci && npm run build)
cp ../../backend/target/teampulse-backend.jar app.jar
cp -R ../../frontend/dist ./dist
bash init.sh
