# DNF 60 怀旧服服务端镜像（Slim，不含完整客户端资源）
# 支持第五章 A5（ch5）与第十二章 A12（ch12）双版本隔离，默认激活 ch12（A12）。
# 构建上下文由 deploy/deploy.ps1 生成：app.jar、webui/dist、launcher/dist、client-patch/、client-patch-ch12/、data/
FROM eclipse-temurin:27-jre

LABEL org.opencontainers.image.title="dnf60-server" \
      org.opencontainers.image.description="DNF 国服 60 版本服务端（A5/A12 双版本，默认激活 A12）：Netty + GraalJS 协议脚本 + MySQL + Web 控制台 + MCP" \
      org.opencontainers.image.version="1.2.14"

ENV TZ=Asia/Shanghai \
    LANG=C.UTF-8 \
    JAVA_OPTS="-XX:MaxRAMPercentage=60 -XX:+UseG1GC" \
    DNF_GAME_ROOT=/app/game-files/client \
    DNF_PATCH_DIR=/app/client-patch \
    DNF_PATCH_SYNC=overwrite

WORKDIR /app

COPY app.jar /app/app.jar
COPY webui/dist /app/webui/dist
COPY web-client/dist /app/web-client/dist
COPY launcher/dist /app/launcher/dist
# 客户端补丁文件集：client-patch/ 为 A5（ch5），client-patch-ch12/ 为 A12（ch12）
COPY client-patch /app/client-patch
COPY client-patch-ch12 /app/client-patch-ch12
# data/ 为规则配置模板；运行时挂载卷会覆盖，首次启动由 entrypoint 补齐缺失文件
COPY data /app/data-template
COPY entrypoint.sh /app/entrypoint.sh

RUN chmod +x /app/entrypoint.sh && mkdir -p /app/data /app/logs /app/config /app/game-files/client /app/game-files/ch12

# 游戏客户端文件（PVF 与更新分发源）、规则配置与 PVF 备份、日志
VOLUME ["/app/game-files", "/app/data", "/app/logs"]

# Web/门户/控制台/MCP、网关、频道（运行时可在控制台增删改）、UDP
EXPOSE 8080 7000-7004 7101 7200 10001 10002 5063/udp 5064/tcp

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080 && printf "GET /api/portal/status HTTP/1.0\r\n\r\n" >&3 && head -1 <&3 | grep -q 200'

ENTRYPOINT ["/app/entrypoint.sh"]
