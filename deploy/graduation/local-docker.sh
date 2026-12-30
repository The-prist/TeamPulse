#!/usr/bin/env bash
# Source to pin the checked endpoint, or execute to pass it to a Node script.
graduation_local_host() {
  local host=${DOCKER_HOST:-}
  # A named context takes precedence over DOCKER_HOST. Inspect reads CLI metadata only.
  if [[ -n ${DOCKER_CONTEXT:-} || -z $host ]]; then
    host=$(docker context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null) || return 1
    host=${host%$'\r'}
  fi
  [[ $host != *$'\n'* && $host != *$'\r'* ]] || return 1
  case "$host" in
    unix:///[!/]*|npipe:////./pipe/?*) printf '%s\n' "$host" ;;
    *) return 1 ;;
  esac
}
if ! graduation_endpoint=$(graduation_local_host); then
  echo '无法确认 Docker 使用本机 Unix 套接字或本机命名管道，已停止。' >&2
  return 1 2>/dev/null || exit 1
fi
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  printf '%s\n' "$graduation_endpoint"
else
  unset DOCKER_CONTEXT
  export DOCKER_HOST="$graduation_endpoint"
fi
