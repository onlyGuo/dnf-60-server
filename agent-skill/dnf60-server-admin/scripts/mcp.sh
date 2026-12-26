#!/usr/bin/env bash
# 用 curl 调用 DNF 60 服务器的 MCP 服务（没有 MCP 客户端时调试用）。
#
# 环境变量：
#   MCP_URL    MCP 端点，如 http://dnf.example.com:8080/mcp
#   MCP_TOKEN  MCP 令牌（控制台创建，dnfmcp_ 开头）
#
# 用法：
#   ./mcp.sh tools                              # 列出工具名、标题与只读标记
#   ./mcp.sh call server_status                 # 调用工具（无参数）
#   ./mcp.sh call get_account '{"username":"test01"}'
#   ./mcp.sh call get_logs '{"level":"WARN","limit":50}'
#   ./mcp.sh resources                          # 列出资源
#   ./mcp.sh read dnf://scripts/dnf-api.d.ts    # 读取资源
#   ./mcp.sh rpc prompts/list '{}'              # 任意 JSON-RPC 方法
#
# 每次运行都会重新 initialize 一个会话，结束时 DELETE 释放。装了 jq 时输出会格式化。
set -euo pipefail

: "${MCP_URL:?请设置 MCP_URL，例如 http://127.0.0.1:8080/mcp}"
: "${MCP_TOKEN:?请设置 MCP_TOKEN（控制台创建的 MCP 令牌）}"

PV="2025-06-18"
HDR=(-H "Authorization: Bearer ${MCP_TOKEN}" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -H "MCP-Protocol-Version: ${PV}")

pretty() { if command -v jq >/dev/null 2>&1; then jq "$@"; else cat; fi; }

# 握手：取响应头中的 Mcp-Session-Id
SID=$(curl -s -D - -o /dev/null "${HDR[@]}" "$MCP_URL" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"'"$PV"'","capabilities":{},"clientInfo":{"name":"mcp.sh","version":"1.0"}}}' \
  | tr -d '\r' | awk -F': ' 'tolower($1)=="mcp-session-id"{print $2}')
if [ -z "$SID" ]; then
  echo "initialize 失败：请检查 MCP_URL 与 MCP_TOKEN（401 表示令牌无效、停用或过期）" >&2
  exit 1
fi
trap 'curl -s -o /dev/null -X DELETE "${HDR[@]}" -H "Mcp-Session-Id: $SID" "$MCP_URL" || true' EXIT
curl -s -o /dev/null "${HDR[@]}" -H "Mcp-Session-Id: $SID" "$MCP_URL" -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'

rpc() { # rpc 方法 参数JSON
  curl -s "${HDR[@]}" -H "Mcp-Session-Id: $SID" "$MCP_URL" -d '{"jsonrpc":"2.0","id":2,"method":"'"$1"'","params":'"$2"'}'
}

cmd="${1:-tools}"
ARGS="${3:-}"
[ -z "$ARGS" ] && ARGS='{}'
case "$cmd" in
  tools)     rpc tools/list '{}' | pretty -r '.result.tools[] | "\(.name)\t\(.title)\t\(if .annotations.readOnlyHint then "只读" else "写" end)"' ;;
  call)      rpc tools/call '{"name":"'"${2:?缺少工具名}"'","arguments":'"$ARGS"'}' | pretty '.result // .error' ;;
  resources) rpc resources/list '{}' | pretty -r '.result.resources[] | "\(.uri)\t\(.title)"' ;;
  read)      rpc resources/read '{"uri":"'"${2:?缺少资源 URI}"'"}' | pretty -r '.result.contents[0].text // .error' ;;
  rpc)       rpc "${2:?缺少方法名}" "$ARGS" | pretty ;;
  *)         echo "未知命令 $cmd（tools / call / resources / read / rpc）" >&2; exit 2 ;;
esac
