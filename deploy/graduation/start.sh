#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
source ./local-docker.sh
[[ -s app.jar && -s dist/index.html ]] || { echo '缺少 app.jar 或 dist/index.html，请先编译或解压编译包。' >&2; exit 1; }
bash init.sh
files=(-p teampulse-graduation -f compose.yaml)
mode=${1:-local}
case "$mode" in
  base) ;;
  local|fallback)
    sha256sum -c weights.sha256
    files+=(-f models.yaml)
    if [[ "$mode" == fallback ]]; then files+=(-f offline.yaml); fi
    ;;
  *) echo '用法 bash start.sh [base|local|fallback]' >&2; exit 2 ;;
esac
docker compose "${files[@]}" config --quiet
docker compose "${files[@]}" up -d --no-build --wait --wait-timeout 240
echo '请在本机打开 http://127.0.0.1:18086 。仅供离线验证。'
