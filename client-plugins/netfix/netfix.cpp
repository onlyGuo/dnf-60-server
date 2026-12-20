// netfix.dll —— DNF_test.exe 服务器地址修正插件
//
// 问题：DNF_test.exe 里有一段调试补丁（VA 0xD03F80）把所有 connect() 的目标 IP 强制改写成 127.0.0.1，
//       端口不变，所以启动参数 "99?主机?端口?…" 里的主机和服务端下发的频道地址都不起作用；
//       只要服务端不在本机，选择频道时就会报「接收频道信息失败」（客户端实际连的是自己）。
// 做法：在主程序的导入表里把 ws2_32!connect 换成我们的版本：当目标是 127.0.0.1 时，改连启动参数里的主机地址
//       （IP 或域名均可，域名在第一次需要时解析并缓存 60 秒，适合 DDNS）。
//       目标不是 127.0.0.1 的连接（例如服务端下发的频道地址）原样放行。
//       仅修改主程序的导入表，不影响 gm.dll 等插件自己的本机连接。
//
// 作为插件由 version.dll 加载（plugins\*.dll，导出 DNFPluginInit）。

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <stdint.h>
#include <string>
#include <vector>

#include "../include/dnf_plugin_api.h"

#pragma comment(lib, "ws2_32.lib")

static const DNFPluginHostApi* g_host = nullptr;

typedef int (WSAAPI* PFN_connect)(SOCKET, const sockaddr*, int);
static PFN_connect g_realConnect = nullptr;

static std::string g_hostText;          // 启动参数里的主机（原文）
static CRITICAL_SECTION g_cs;
static uint32_t g_targetAddr = 0;       // 网络序，0 = 尚未解析 / 无需改写
static DWORD g_resolvedAt = 0;
static bool g_sameAsLoopback = false;
static volatile LONG g_logCount = 0;

static void Log(const char* fmt, ...) {
    if (!g_host || !g_host->Log) return;
    char buf[512];
    va_list ap;
    va_start(ap, fmt);
    _vsnprintf_s(buf, sizeof(buf), _TRUNCATE, fmt, ap);
    va_end(ap);
    g_host->Log("[netfix] %s", buf);
}

// ---------------- 启动参数：99?host?port?... ----------------

static std::string Narrow(const wchar_t* w) {
    if (!w) return std::string();
    int n = WideCharToMultiByte(CP_ACP, 0, w, -1, nullptr, 0, nullptr, nullptr);
    if (n <= 1) return std::string();
    std::string s((size_t)n - 1, '\0');
    WideCharToMultiByte(CP_ACP, 0, w, -1, &s[0], n, nullptr, nullptr);
    return s;
}

static bool ParseCommandLine(std::string& host, int& port) {
    std::string cmd = Narrow(GetCommandLineW());
    // 取出含 '?' 的那一段（可能带引号）
    size_t q = cmd.find('?');
    if (q == std::string::npos) return false;
    size_t b = cmd.rfind(' ', q);
    b = (b == std::string::npos) ? 0 : b + 1;
    if (b < cmd.size() && cmd[b] == '"') b++;
    size_t e = cmd.find_first_of(" \"", q);
    std::string arg = cmd.substr(b, e == std::string::npos ? std::string::npos : e - b);
    std::vector<std::string> f;
    size_t p = 0;
    while (true) {
        size_t k = arg.find('?', p);
        f.push_back(arg.substr(p, k == std::string::npos ? std::string::npos : k - p));
        if (k == std::string::npos) break;
        p = k + 1;
    }
    if (f.size() < 3 || f[1].empty()) return false;
    host = f[1];
    port = atoi(f[2].c_str());
    return true;
}

// ---------------- 解析目标地址 ----------------

static bool ResolveHost(const std::string& h, uint32_t& outNetOrder) {
    in_addr a;
    if (inet_pton(AF_INET, h.c_str(), &a) == 1) { outNetOrder = a.s_addr; return true; }
    WSADATA wd;
    WSAStartup(MAKEWORD(2, 2), &wd); // 引用计数：游戏自己的 WSAStartup / WSACleanup 不受影响
    addrinfo hints = {};
    hints.ai_family = AF_INET;
    hints.ai_socktype = SOCK_STREAM;
    addrinfo* res = nullptr;
    int rc = getaddrinfo(h.c_str(), nullptr, &hints, &res);
    bool ok = false;
    if (rc == 0 && res) {
        outNetOrder = ((sockaddr_in*)res->ai_addr)->sin_addr.s_addr;
        ok = true;
    }
    if (res) freeaddrinfo(res);
    return ok;
}

static bool CurrentTarget(uint32_t& out) {
    bool ok = false;
    EnterCriticalSection(&g_cs);
    DWORD now = GetTickCount();
    if (g_targetAddr == 0 || now - g_resolvedAt > 60000) {
        uint32_t ip = 0;
        if (ResolveHost(g_hostText, ip)) {
            if (ip != g_targetAddr) Log("服务器地址 %s -> %u.%u.%u.%u", g_hostText.c_str(), ip & 255, (ip >> 8) & 255, (ip >> 16) & 255, ip >> 24);
            g_targetAddr = ip;
            g_resolvedAt = now;
        } else {
            Log("无法解析服务器地址 %s", g_hostText.c_str());
            g_resolvedAt = now - 50000; // 10 秒后重试
        }
    }
    if (g_targetAddr != 0) { out = g_targetAddr; ok = true; }
    LeaveCriticalSection(&g_cs);
    return ok;
}

// ---------------- connect 钩子 ----------------

static int WSAAPI MyConnect(SOCKET s, const sockaddr* name, int len) {
    if (name && len >= (int)sizeof(sockaddr_in) && name->sa_family == AF_INET) {
        const sockaddr_in* in = (const sockaddr_in*)name;
        if (in->sin_addr.s_addr == htonl(INADDR_LOOPBACK)) {
            uint32_t target = 0;
            if (CurrentTarget(target) && target != htonl(INADDR_LOOPBACK)) {
                sockaddr_in patched = *in;
                patched.sin_addr.s_addr = target;
                if (InterlockedIncrement(&g_logCount) <= 20)
                    Log("连接 127.0.0.1:%u 改为 %s:%u", ntohs(in->sin_port), g_hostText.c_str(), ntohs(in->sin_port));
                return g_realConnect(s, (const sockaddr*)&patched, (int)sizeof(patched));
            }
        }
    }
    return g_realConnect(s, name, len);
}

// ---------------- 导入表替换 ----------------

static int PatchImports(HMODULE mod, void* from, void* to) {
    BYTE* base = (BYTE*)mod;
    IMAGE_DOS_HEADER* dos = (IMAGE_DOS_HEADER*)base;
    if (dos->e_magic != IMAGE_DOS_SIGNATURE) return 0;
    IMAGE_NT_HEADERS* nt = (IMAGE_NT_HEADERS*)(base + dos->e_lfanew);
    IMAGE_DATA_DIRECTORY dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    if (!dir.VirtualAddress) return 0;
    int n = 0;
    __try {
        for (IMAGE_IMPORT_DESCRIPTOR* d = (IMAGE_IMPORT_DESCRIPTOR*)(base + dir.VirtualAddress); d->Name; ++d) {
            for (void** t = (void**)(base + d->FirstThunk); *t; ++t) {
                if (*t == from) {
                    DWORD old;
                    if (VirtualProtect(t, sizeof(void*), PAGE_READWRITE, &old)) {
                        *t = to;
                        VirtualProtect(t, sizeof(void*), old, &old);
                        n++;
                    }
                }
            }
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return n;
    }
    return n;
}

extern "C" __declspec(dllexport) int __cdecl DNFPluginInit(const DNFPluginHostApi* host) {
    g_host = host;
    InitializeCriticalSection(&g_cs);

    int port = 0;
    if (!ParseCommandLine(g_hostText, port)) {
        Log("启动参数里没有服务器地址（需要 99?主机?端口?…），不做地址修正");
        return 1;
    }
    HMODULE ws = LoadLibraryW(L"ws2_32.dll");
    g_realConnect = ws ? (PFN_connect)GetProcAddress(ws, "connect") : nullptr;
    if (!g_realConnect) {
        Log("找不到 ws2_32!connect");
        return 0;
    }
    int n = PatchImports(GetModuleHandleW(nullptr), (void*)g_realConnect, (void*)&MyConnect);
    Log("服务器地址 %s:%d；已替换主程序导入表中的 connect %d 处", g_hostText.c_str(), port, n);
    if (n == 0) {
        // 导入表里找不到 connect（客户端可能用 GetProcAddress 动态取），改为直接钩住 ws2_32!connect 入口
        BYTE* fn = (BYTE*)g_realConnect;
        static const BYTE hotpatch[5] = { 0x8B, 0xFF, 0x55, 0x8B, 0xEC }; // mov edi,edi; push ebp; mov ebp,esp
        if (host && host->InstallJumpHook && memcmp(fn, hotpatch, 5) == 0) {
            void* tramp = nullptr;
            if (host->InstallJumpHook(fn, (void*)&MyConnect, &tramp, 5) && tramp) {
                g_realConnect = (PFN_connect)tramp;
                Log("已改用入口钩子");
                return 1;
            }
        }
        Log("无法安装 connect 钩子");
        return 0;
    }
    return 1;
}

BOOL APIENTRY DllMain(HMODULE, DWORD, LPVOID) { return TRUE; }
