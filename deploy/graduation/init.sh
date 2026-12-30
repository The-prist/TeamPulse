#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077
if [[ -e .env || -L .env ]]; then echo '已有 .env，已保留，未覆盖。'; exit 0; fi
command -v openssl >/dev/null
set -C
{
  for k in STAGE_MYSQL_ROOT STAGE_DB_PASSWORD STAGE_REDIS_PASSWORD STAGE_JWT STAGE_ADMIN_PASSWORD; do
    value=$(openssl rand -hex 32)
    printf '%s=%s\n' "$k" "$value"
  done
} > .env
echo '已生成本目录独立配置。默认未启用外部模型。'
