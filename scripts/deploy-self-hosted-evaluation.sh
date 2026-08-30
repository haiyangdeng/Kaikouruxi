#!/usr/bin/env bash
set -euo pipefail

project_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
server="codex@121.199.75.201"
remote_directory="/opt/kaikou-ruxi"
control_path="/tmp/kaikou-ruxi-ssh-$$"
ssh_options=(-o BatchMode=yes -o ControlMaster=auto -o ControlPersist=120 -o "ControlPath=${control_path}")

close_connection() {
  ssh -o "ControlPath=${control_path}" -O exit "${server}" >/dev/null 2>&1 || true
}
trap close_connection EXIT

echo "正在上传代码；不会上传本地 .env、运行时文件或微信私有配置。"
rsync --archive --compress \
  -e "ssh -o BatchMode=yes -o ControlMaster=auto -o ControlPersist=120 -o ControlPath=${control_path}" \
  --exclude '.env' \
  --exclude '.git' \
  --exclude '.runtime' \
  --exclude 'node_modules' \
  --exclude 'project.private.config.json' \
  --exclude 'miniprogram/config.local.js' \
  "${project_directory}/" "${server}:${remote_directory}/"

echo "正在服务器构建离线识别镜像，首次下载模型可能需要数分钟。"
ssh "${ssh_options[@]}" -t "${server}" "cd '${remote_directory}' && chmod +x scripts/configure-self-hosted-evaluation.sh && ./scripts/configure-self-hosted-evaluation.sh"

echo
echo "部署完成。ICP备案、DNS 和证书生效后可访问："
echo "小程序 API：https://api.kaikouruxi.top/api/health"
echo "内容管理后台：https://admin.kaikouruxi.top/admin/"
