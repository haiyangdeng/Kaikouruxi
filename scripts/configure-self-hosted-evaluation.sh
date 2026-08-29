#!/usr/bin/env bash
set -euo pipefail

project_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
environment_file="${project_directory}/.env"

if [[ ! -f "${environment_file}" ]]; then
  echo "未找到 ${environment_file}，请先完成服务器部署。" >&2
  exit 1
fi

python3 - "${environment_file}" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
removed = {
    'KAIKOU_EVALUATION_PROVIDER',
    'KAIKOU_TENCENT_SOE_APP_ID',
    'KAIKOU_TENCENT_SOE_SECRET_ID',
    'KAIKOU_TENCENT_SOE_SECRET_KEY',
}
lines = path.read_text(encoding='utf-8').splitlines()
kept = [line for line in lines if line.split('=', 1)[0] not in removed]
temporary = path.with_name(f'{path.name}.tmp')
temporary.write_text('\n'.join(kept + ['KAIKOU_EVALUATION_PROVIDER=self-hosted']) + '\n', encoding='utf-8')
temporary.chmod(0o600)
temporary.replace(path)
PY

cd "${project_directory}"
sudo docker compose up -d --build --force-recreate

echo "自托管口语评分已启用。"
curl --fail --silent --show-error http://127.0.0.1:3100/api/health
printf '\n'
