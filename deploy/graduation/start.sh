#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
source ./local-docker.sh
[[ -s app.jar && -s dist/index.html ]] || { echo '缺少 app.jar 或 dist/index.html，请先编译或解压编译包。' >&2; exit 1; }
bash init.sh
project=teampulse-graduation
if [[ ${TP_GRAD_DEMO:-0} == 1 ]]; then project=teampulse-defense; fi
files=(-p "$project" -f compose.yaml)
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
# Reusing stopped sidecars can leave them in the old backend network namespace.
# Recreate the containers together, preserving the named MySQL data volume.
docker compose "${files[@]}" up -d --no-build --force-recreate --wait --wait-timeout 240
if [[ "$mode" != base ]]; then
  docker compose "${files[@]}" exec -T backend bash -ec '
    for port in 18992 18994; do
      if ! (: > /dev/tcp/127.0.0.1/$port); then
        echo "模型端口 $port 从后端不可达" >&2
        exit 1
      fi
    done'
  echo '已从后端确认本地生成和语义服务网络可达。'
fi
echo '请在本机打开 http://127.0.0.1:18086 。仅供离线验证。'
