#!/usr/bin/env bash
set -euo pipefail

project_directory="$(cd "$(dirname "$0")" && pwd)"
cd "${project_directory}"

echo "========================================"
echo " 开口入戏 · 一键部署"
echo "========================================"
echo

./scripts/deploy-self-hosted-evaluation.sh

echo
echo "部署流程已完成。"
echo "后台地址：https://admin.kaikouruxi.top/admin/"
open "https://admin.kaikouruxi.top/admin/" 2>/dev/null || true

echo
read -r -p "按回车键关闭窗口..." _
