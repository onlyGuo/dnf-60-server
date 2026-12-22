#!/usr/bin/env bash
set -euo pipefail

# 首次启动：把镜像内的规则配置模板复制到数据卷（已存在的文件不覆盖）
mkdir -p /app/data
if [ -d /app/data-template ]; then
  cp -rn /app/data-template/. /app/data/ 2>/dev/null || true
fi

if [ ! -f /app/game-files/ch12/Script.pvf ] && [ ! -f "${DNF_GAME_ROOT}/Script.pvf" ]; then
  echo "[warn] 未找到 Script.pvf（/app/game-files/ch12 或 ${DNF_GAME_ROOT}）：请把完整游戏客户端放到对应目录" >&2
fi

exec java --enable-native-access=ALL-UNNAMED -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 ${JAVA_OPTS} \
  -jar /app/app.jar \
  --dnf.paths.game-root="${DNF_GAME_ROOT}" \
  --dnf.paths.data=/app/data \
  --dnf.paths.launcher=/app/launcher/dist \
  --logging.file.name=/app/logs/server.log \
  "$@"
