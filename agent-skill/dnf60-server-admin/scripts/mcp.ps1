<#
.SYNOPSIS
  用 PowerShell 调用 DNF 60 服务器的 MCP 服务（没有 MCP 客户端时调试用，兼容 Windows PowerShell 5.1）。

.EXAMPLE
  $env:MCP_URL = 'http://127.0.0.1:8080/mcp'; $env:MCP_TOKEN = 'dnfmcp_xxxx'
  .\mcp.ps1 tools                                   # 列出工具
  .\mcp.ps1 call server_status                      # 调用工具
  .\mcp.ps1 call get_account '{"username":"test01"}'
  .\mcp.ps1 resources                               # 列出资源
  .\mcp.ps1 read dnf://scripts/dnf-api.d.ts         # 读取资源
  .\mcp.ps1 rpc prompts/list                        # 任意 JSON-RPC 方法
#>
param(
    [Parameter(Position = 0)][string]$Command = 'tools',
    [Parameter(Position = 1)][string]$Name,
    [Parameter(Position = 2)][string]$Arguments = '{}'
)
$ErrorActionPreference = 'Stop'
if (-not $env:MCP_URL) { throw '请设置环境变量 MCP_URL，例如 http://127.0.0.1:8080/mcp' }
if (-not $env:MCP_TOKEN) { throw '请设置环境变量 MCP_TOKEN（控制台创建的 MCP 令牌）' }

$headers = @{
    'Authorization'        = "Bearer $($env:MCP_TOKEN)"
    'Accept'               = 'application/json, text/event-stream'
    'MCP-Protocol-Version' = '2025-06-18'
}

# 发送一条 JSON-RPC 消息，返回 (响应对象, 响应头)；响应体按 UTF-8 解码
function Send-Mcp([string]$Body, [hashtable]$Extra = @{}) {
    $h = $headers.Clone()
    foreach ($k in $Extra.Keys) { $h[$k] = $Extra[$k] }
    $bytes = [Text.Encoding]::UTF8.GetBytes($Body)
    $r = Invoke-WebRequest -Uri $env:MCP_URL -Method Post -Headers $h -ContentType 'application/json; charset=utf-8' -Body $bytes -UseBasicParsing
    $text = ''
    if ($r.RawContentStream -and $r.RawContentStream.Length -gt 0) {
        $text = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    }
    $obj = $null
    if ($text) { $obj = $text | ConvertFrom-Json }
    return @($obj, $r.Headers)
}

# 握手
$init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"mcp.ps1","version":"1.0"}}}'
$res = Send-Mcp $init
$sid = $res[1]['Mcp-Session-Id']
if (-not $sid) { throw 'initialize 失败：没有返回 Mcp-Session-Id' }
$s = @{ 'Mcp-Session-Id' = $sid }
Send-Mcp '{"jsonrpc":"2.0","method":"notifications/initialized"}' $s | Out-Null

function Invoke-Rpc([string]$Method, [string]$ParamsJson) {
    $body = '{"jsonrpc":"2.0","id":2,"method":"' + $Method + '","params":' + $ParamsJson + '}'
    $r = (Send-Mcp $body $s)[0]
    if ($r.error) { throw "JSON-RPC 错误 $($r.error.code)：$($r.error.message)" }
    return $r.result
}

try {
    switch ($Command) {
        'tools' {
            (Invoke-Rpc 'tools/list' '{}').tools | ForEach-Object {
                [pscustomobject]@{ 名称 = $_.name; 标题 = $_.title; 类型 = $(if ($_.annotations.readOnlyHint) { '只读' } else { '写' }) }
            } | Format-Table -AutoSize
        }
        'call' {
            if (-not $Name) { throw '缺少工具名' }
            $r = Invoke-Rpc 'tools/call' ('{"name":"' + $Name + '","arguments":' + $Arguments + '}')
            if ($r.isError) { Write-Warning $r.content[0].text } else { $r.content[0].text }
        }
        'resources' { (Invoke-Rpc 'resources/list' '{}').resources | Select-Object uri, title | Format-Table -AutoSize }
        'read' {
            if (-not $Name) { throw '缺少资源 URI' }
            (Invoke-Rpc 'resources/read' ('{"uri":"' + $Name + '"}')).contents[0].text
        }
        'rpc' {
            if (-not $Name) { throw '缺少方法名' }
            Invoke-Rpc $Name $Arguments | ConvertTo-Json -Depth 20
        }
        default { throw "未知命令 $Command（tools / call / resources / read / rpc）" }
    }
}
finally {
    # 结束会话
    try { Invoke-WebRequest -Uri $env:MCP_URL -Method Delete -Headers ($headers + $s) -UseBasicParsing | Out-Null } catch { }
}
