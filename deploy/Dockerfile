# DNF 60 怀旧服服务端镜像
# 构建上下文由 deploy/build-context.ps1 生成：app.jar、webui/dist、launcher/dist、data/
FROM eclipse-temurin:27-jre

LABEL org.opencontainers.image.title="dnf60-server" \
      org.opencontainers.image.description="DNF 国服 60 版本服务端：Netty + GraalJS 协议脚本 + MySQL + Web 控制台 + MCP" \
      org.opencontainers.image.version="1.0.1"

ENV TZ=Asia/Shanghai \
    LANG=C.UTF-8 \
    JAVA_OPTS="-XX:MaxRAMPercentage=60 -XX:+UseG1GC" \
    DNF_GAME_ROOT=/app/game-files/client \
    DNF_PATCH_DIR=/app/client-patch \
    DNF_PATCH_SYNC=overwrite

WORKDIR /app

COPY app.jar /app/app.jar
COPY webui/dist /app/webui/dist
COPY launcher/dist /app/launcher/dist
# 客户端补丁文件集（修复版 DNF_test.exe 等）：服务端启动时同步到游戏目录，保证 patch.zip / 登录器分发的补丁正确
COPY client-patch /app/client-patch
# data/ 为规则配置模板；运行时挂载卷会覆盖，首次启动由 entrypoint 补齐缺失文件
COPY data /app/data-template
COPY entrypoint.sh /app/entrypoint.sh

RUN chmod +x /app/entrypoint.sh && mkdir -p /app/data /app/logs /app/config /app/game-files/client

# 游戏客户端文件（PVF 与更新分发源）、规则配置与 PVF 备份、日志、可选私密配置
VOLUME ["/app/game-files", "/app/data", "/app/logs"]

# Web/门户/控制台/MCP、网关、频道（运行时可在控制台增删改）、UDP
EXPOSE 8080 7000-7004 7101 7200 10001 10002 5063/udp

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080 && printf "GET /api/portal/status HTTP/1.0\r\n\r\n" >&3 && head -1 <&3 | grep -q 200'

ENTRYPOINT ["/app/entrypoint.sh"]
