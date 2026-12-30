#!/usr/bin/env bash
# Builds from the repository. For a compiled package only init.sh is necessary.
set -euo pipefail
cd -- "$(dirname -- "$0")"
source ./local-docker.sh
if [[ -e dist || -e app.jar ]]; then
  echo '本目录已有编译产物。请先另存，或使用新的工作目录。' >&2
  exit 2
fi
(cd ../../backend && mvn -B clean package)
(cd ../../frontend && npm ci && MSYS2_ENV_CONV_EXCL=VITE_API_BASE VITE_API_BASE=/api/v1 npm run build)
cp ../../backend/target/teampulse-backend.jar app.jar
cp -R ../../frontend/dist ./dist
bash init.sh
