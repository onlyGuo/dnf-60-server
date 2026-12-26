#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdarg.h>
#include <string.h>
#include <wchar.h>
#include <string>
#include "..\..\地下城与勇士\client-plugins\include\dnf_plugin_api.h"
#include "minhook\include\MinHook.h"

// ============================================================================
// A12 plugins\core.dll (Minimal Baseline + TerSafe Stub + Diagnostic Logger)
// - ZERO 2010 A5 hardcoded addresses
// - Safe host API implementation for version.dll loader
// - Non-intrusive fatal exception logger (EXCEPTION_CONTINUE_SEARCH)
// - TerSafe.dll stub (CreateObj @18) + LoadLibrary/GetModuleHandle/
//   GetFileAttributes redirection for 2011 CN A12 offline/private server
// ============================================================================

static CRITICAL_SECTION g_cs;
static HMODULE g_hSelf = NULL;
static std::wstring g_pluginsDir;
static HWND g_gameHwnd = NULL;
static void __cdecl HostLog(const char* fmt, ...);
static volatile LONG g_vehLogged = 0;
static volatile LONG g_crashUploaderSpawned = 0;
static volatile LONG g_hook1BBB5A0Logged = 0;

static BOOL SafeReadDword(uintptr_t addr, DWORD* out) {
    if (!out || addr < 0x10000 || addr > 0x7FFFFFF0) return FALSE;
    __try {
        *out = *(const DWORD*)addr;
        return TRUE;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return FALSE;
    }
}

// Unpacked 2011 CN A12 DNF.exe calls the TVMP skill-check observer sub_1BBB5A0(a1)
// (void __cdecl, 1 caller at 0x01B05878 -> sub_1BBDB88(v2, v6) -> sub_1B598BA ->
// sub_38C4410 -> sub_1B69032(edx, out) -> 0x01B08900).
// In the unpacked dump, TVMP globals (0x01BEC890/0x01BEC898/0x01BEB450/...) are zeroed
// and sub_1B69032 receives an unmapped 0x88xxxxxx/0x8Cxxxxxx pointer (e.g. 0x8C04CE00),
// crashing deterministically at DNF.exe+0x1708900 (0x01B08900) on skills like BBQ (14) and 39.
// Bypassing this void TVMP observer avoids the crash without touching ordinary game code.
static void (__cdecl *o_sub_1BBB5A0)(const BYTE*) = NULL;
static void __cdecl h_sub_1BBB5A0(const BYTE* a1) {
    if (InterlockedIncrement(&g_hook1BBB5A0Logged) <= 16 && a1) {
        WORD v5 = 0, v3 = 0;
        BYTE v2 = 0, v6 = 0;
        __try {
            v5 = *(const WORD*)(a1 + 7);
            v3 = *(const WORD*)(a1 + 9);
            v2 = *(const BYTE*)(a1 + 11);
            v6 = *(const BYTE*)(a1 + 12);
        } __except (EXCEPTION_EXECUTE_HANDLER) {}
        HostLog("[core-a12][tvmp] Bypassed sub_1BBB5A0(a1=%p) v5=%u v3=%u v2=%u v6=%u",
            a1, (unsigned)v5, (unsigned)v3, (unsigned)v2, (unsigned)v6);
    }
    return;
}

static void InstallDiagHooks(HMODULE hExe) {
    if ((uintptr_t)hExe != 0x00400000) return;
    BYTE sig[6] = { 0 };
    MEMORY_BASIC_INFORMATION mbi = { 0 };
    if (!VirtualQuery((void*)0x01BBB5A0, &mbi, sizeof(mbi)) || mbi.State != MEM_COMMIT) return;
    memcpy(sig, (const void*)0x01BBB5A0, 6);
    if (sig[0] == 0x55 && sig[1] == 0x8B && sig[2] == 0xEC && sig[3] == 0x83 && sig[4] == 0xEC && sig[5] == 0x18) {
        if (MH_CreateHook((void*)0x01BBB5A0, (void*)h_sub_1BBB5A0, (void**)&o_sub_1BBB5A0) == MH_OK &&
            MH_EnableHook((void*)0x01BBB5A0) == MH_OK) {
            HostLog("[core-a12][tvmp] Installed bypass hook on unpacked TVMP observer sub_1BBB5A0");
        }
    }
}

static void InitPluginsDir(HMODULE hSelf) {
    wchar_t path[MAX_PATH] = { 0 };
    GetModuleFileNameW(hSelf, path, MAX_PATH);
    std::wstring s(path);
    size_t pos = s.find_last_of(L"\\/");
    g_pluginsDir = (pos != std::wstring::npos) ? s.substr(0, pos) : L".";
}

static void __cdecl HostLog(const char* fmt, ...) {
    EnterCriticalSection(&g_cs);
    std::wstring logPath = g_pluginsDir + L"\\plugins.log";
    FILE* f = _wfopen(logPath.c_str(), L"a");
    if (f) {
        SYSTEMTIME st;
        GetLocalTime(&st);
        fprintf(f, "[%02u:%02u:%02u.%03u] ", st.wHour, st.wMinute, st.wSecond, st.wMilliseconds);
        va_list ap;
        va_start(ap, fmt);
        vfprintf(f, fmt, ap);
        va_end(ap);
        fprintf(f, "\n");
        fclose(f);
    }
    LeaveCriticalSection(&g_cs);
}

// ============================================================================
// TerSafe.dll Stub (matches DNF60A12-Server tersafe_stub.c & 2011 CN A12 calls)
// ============================================================================
#define VTBL_SLOTS 256

typedef int (__stdcall *ts_stub_t)();

static int __stdcall ts_ret0  (void)                                               { return 0; }
static int __stdcall ts_ret0_1(int)                                                { return 0; }
static int __stdcall ts_ret0_2(int, int)                                           { return 0; }
static int __stdcall ts_ret0_3(int, int, int)                                      { return 0; }
static int __stdcall ts_ret0_7(int, int, int, int, int, int, int)                  { return 0; }
static int __stdcall ts_ret1_1(int)                                                { return 1; }

static ts_stub_t g_vtblDefault[VTBL_SLOTS];
static ts_stub_t g_vtblObj3[VTBL_SLOTS];
static ts_stub_t g_vtblObj7[VTBL_SLOTS];

struct TsSlotKind { int slot; int kind; };

static const TsSlotKind kTableObj3[8] = {
    {0, 3}, {1, 0}, {2, 2}, {5, 0}, {6, 0}, {8, 7}, {10, 7}, {12, 1}
};
static const TsSlotKind kTableObj7[10] = {
    {0, 1}, {1, 2}, {2, 2}, {3, 2}, {10, 0}, {11, 2}, {12, 1}, {13, 0}, {15, 0}, {16, 1}
};

static ts_stub_t TsStubForKind(int kind) {
    switch (kind) {
    case 1:  return (ts_stub_t)ts_ret0_1;
    case 2:  return (ts_stub_t)ts_ret0_2;
    case 3:  return (ts_stub_t)ts_ret0_3;
    case 7:  return (ts_stub_t)ts_ret0_7;
    default: return (ts_stub_t)ts_ret0;
    }
}

static void TsFillVtbl(ts_stub_t* vtbl, const TsSlotKind* tbl, int n) {
    for (int i = 0; i < VTBL_SLOTS; ++i) vtbl[i] = (ts_stub_t)ts_ret0;
    for (int i = 0; i < n; ++i) vtbl[tbl[i].slot] = TsStubForKind(tbl[i].kind);
}

static struct { ts_stub_t* vtbl; } g_objDefault = { g_vtblDefault };
static struct { ts_stub_t* vtbl; } g_obj3       = { g_vtblObj3 };
static struct { ts_stub_t* vtbl; } g_obj7       = { g_vtblObj7 };

static void TersafeStubInit() {
    for (int i = 0; i < VTBL_SLOTS; ++i) g_vtblDefault[i] = (ts_stub_t)ts_ret0;
    TsFillVtbl(g_vtblObj3, kTableObj3, 8);
    TsFillVtbl(g_vtblObj7, kTableObj7, 10);
    g_vtblObj7[16] = (ts_stub_t)ts_ret1_1; // slot 16 (offset 0x40): packet dispatch allow = 1
}

extern "C" void* __cdecl CreateObj(int which) {
    HostLog("[core-a12][tersafe] CreateObj(%d) -> stub", which);
    if (which == 3) return &g_obj3;
    if (which == 7) return &g_obj7;
    return &g_objDefault;
}

static BOOL IsTersafePathW(const wchar_t* path) {
    if (!path || !path[0]) return FALSE;
    const wchar_t* base = path;
    for (const wchar_t* p = path; *p; ++p) {
        if (*p == L'\\' || *p == L'/') base = p + 1;
    }
    return (_wcsicmp(base, L"tersafe.dll") == 0 || _wcsicmp(base, L"tersafe") == 0);
}

static BOOL IsTersafePathA(const char* path) {
    if (!path || !path[0]) return FALSE;
    const char* base = path;
    for (const char* p = path; *p; ++p) {
        if (*p == '\\' || *p == '/') base = p + 1;
    }
    return (_stricmp(base, "tersafe.dll") == 0 || _stricmp(base, "tersafe") == 0);
}

static HMODULE (WINAPI *o_LoadLibraryW)(LPCWSTR) = NULL;
static HMODULE (WINAPI *o_LoadLibraryA)(LPCSTR) = NULL;
static HMODULE (WINAPI *o_LoadLibraryExW)(LPCWSTR, HANDLE, DWORD) = NULL;
static HMODULE (WINAPI *o_LoadLibraryExA)(LPCSTR, HANDLE, DWORD) = NULL;
static HMODULE (WINAPI *o_GetModuleHandleW)(LPCWSTR) = NULL;
static HMODULE (WINAPI *o_GetModuleHandleA)(LPCSTR) = NULL;
static DWORD   (WINAPI *o_GetFileAttributesW)(LPCWSTR) = NULL;
static DWORD   (WINAPI *o_GetFileAttributesA)(LPCSTR) = NULL;
static volatile LONG g_tsRedirectCount = 0;

static void LogTsRedirectW(const char* fn, LPCWSTR path) {
    if (InterlockedIncrement(&g_tsRedirectCount) <= 40) {
        char utf8[MAX_PATH * 2] = { 0 };
        if (path) WideCharToMultiByte(CP_UTF8, 0, path, -1, utf8, sizeof(utf8), NULL, NULL);
        HostLog("[core-a12][tersafe] %s(%s) -> core.dll stub", fn, utf8);
    }
}

static void LogTsRedirectA(const char* fn, LPCSTR path) {
    if (InterlockedIncrement(&g_tsRedirectCount) <= 40) {
        HostLog("[core-a12][tersafe] %s(%s) -> core.dll stub", fn, path ? path : "(null)");
    }
}

static HMODULE WINAPI h_LoadLibraryW(LPCWSTR n) {
    if (IsTersafePathW(n)) { LogTsRedirectW("LoadLibraryW", n); return g_hSelf; }
    return o_LoadLibraryW(n);
}
static HMODULE WINAPI h_LoadLibraryA(LPCSTR n) {
    if (IsTersafePathA(n)) { LogTsRedirectA("LoadLibraryA", n); return g_hSelf; }
    return o_LoadLibraryA(n);
}
static HMODULE WINAPI h_LoadLibraryExW(LPCWSTR n, HANDLE f, DWORD fl) {
    if (IsTersafePathW(n)) { LogTsRedirectW("LoadLibraryExW", n); return g_hSelf; }
    return o_LoadLibraryExW(n, f, fl);
}
static HMODULE WINAPI h_LoadLibraryExA(LPCSTR n, HANDLE f, DWORD fl) {
    if (IsTersafePathA(n)) { LogTsRedirectA("LoadLibraryExA", n); return g_hSelf; }
    return o_LoadLibraryExA(n, f, fl);
}
static HMODULE WINAPI h_GetModuleHandleW(LPCWSTR n) {
    if (IsTersafePathW(n)) { LogTsRedirectW("GetModuleHandleW", n); return g_hSelf; }
    return o_GetModuleHandleW(n);
}
static HMODULE WINAPI h_GetModuleHandleA(LPCSTR n) {
    if (IsTersafePathA(n)) { LogTsRedirectA("GetModuleHandleA", n); return g_hSelf; }
    return o_GetModuleHandleA(n);
}
static DWORD WINAPI h_GetFileAttributesW(LPCWSTR n) {
    if (IsTersafePathW(n)) { LogTsRedirectW("GetFileAttributesW", n); return FILE_ATTRIBUTE_NORMAL; }
    return o_GetFileAttributesW(n);
}
static DWORD WINAPI h_GetFileAttributesA(LPCSTR n) {
    if (IsTersafePathA(n)) { LogTsRedirectA("GetFileAttributesA", n); return FILE_ATTRIBUTE_NORMAL; }
    return o_GetFileAttributesA(n);
}

static int InstallTersafeApiHooks() {
    if (MH_Initialize() != MH_OK) {
        HostLog("[core-a12][tersafe] MH_Initialize FAILED");
        return 0;
    }
    HMODULE hK32 = GetModuleHandleW(L"kernel32.dll");
    if (!hK32) return 0;

    struct HookEntry { const char* name; void* detour; void** orig; };
    HookEntry entries[] = {
        { "LoadLibraryW",       (void*)h_LoadLibraryW,       (void**)&o_LoadLibraryW       },
        { "LoadLibraryA",       (void*)h_LoadLibraryA,       (void**)&o_LoadLibraryA       },
        { "LoadLibraryExW",     (void*)h_LoadLibraryExW,     (void**)&o_LoadLibraryExW     },
        { "LoadLibraryExA",     (void*)h_LoadLibraryExA,     (void**)&o_LoadLibraryExA     },
        { "GetModuleHandleW",   (void*)h_GetModuleHandleW,   (void**)&o_GetModuleHandleW   },
        { "GetModuleHandleA",   (void*)h_GetModuleHandleA,   (void**)&o_GetModuleHandleA   },
        { "GetFileAttributesW", (void*)h_GetFileAttributesW, (void**)&o_GetFileAttributesW },
        { "GetFileAttributesA", (void*)h_GetFileAttributesA, (void**)&o_GetFileAttributesA },
    };
    int installed = 0;
    for (size_t i = 0; i < sizeof(entries) / sizeof(entries[0]); ++i) {
        void* tgt = (void*)GetProcAddress(hK32, entries[i].name);
        if (tgt && MH_CreateHook(tgt, entries[i].detour, entries[i].orig) == MH_OK &&
            MH_EnableHook(tgt) == MH_OK) {
            ++installed;
        }
    }
    HostLog("[core-a12][tersafe] Installed %d/%u kernel32 redirection hooks (self=%p)",
            installed, (unsigned)(sizeof(entries) / sizeof(entries[0])), g_hSelf);
    return installed;
}

// ============================================================================
// Diagnostic VEH logger (non-intrusive)
// ============================================================================
static void FormatModuleOffset(const void* addr, char* out, size_t outSize) {
    HMODULE hMod = NULL;
    if (GetModuleHandleExA(
            GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
            (LPCSTR)addr, &hMod) && hMod) {
        char modPath[MAX_PATH] = { 0 };
        GetModuleFileNameA(hMod, modPath, MAX_PATH);
        const char* base = strrchr(modPath, '\\');
        base = base ? (base + 1) : modPath;
        uintptr_t off = (uintptr_t)addr - (uintptr_t)hMod;
        _snprintf(out, outSize, "%s+0x%lX", base, (unsigned long)off);
        out[outSize - 1] = '\0';
    } else {
        _snprintf(out, outSize, "0x%p", addr);
        out[outSize - 1] = '\0';
    }
}

static LONG (NTAPI *o_RtlEnterCriticalSection)(LPCRITICAL_SECTION) = NULL;
static BOOLEAN (NTAPI *o_RtlTryEnterCriticalSection)(LPCRITICAL_SECTION) = NULL;
static volatile LONG g_tvmpInitSpin = 0;

static void EnsureTvmpCriticalSection(LPCRITICAL_SECTION cs) {
    uintptr_t a = (uintptr_t)cs;
    if (a >= 0x01B90000 && a < 0x01BF2000 && cs->DebugInfo == NULL && cs->LockCount == 0) {
        while (InterlockedExchange(&g_tvmpInitSpin, 1) != 0) {
            Sleep(0);
        }
        if (cs->DebugInfo == NULL && cs->LockCount == 0) {
            InitializeCriticalSection(cs);
            HostLog("[core-a12][tvmp] Auto-initialized unpacked TVMP critical section at 0x%08lX", (unsigned long)a);
        }
        InterlockedExchange(&g_tvmpInitSpin, 0);
    }
}

static LONG NTAPI h_RtlEnterCriticalSection(LPCRITICAL_SECTION cs) {
    EnsureTvmpCriticalSection(cs);
    return o_RtlEnterCriticalSection(cs);
}

static BOOLEAN NTAPI h_RtlTryEnterCriticalSection(LPCRITICAL_SECTION cs) {
    EnsureTvmpCriticalSection(cs);
    return o_RtlTryEnterCriticalSection(cs);
}

static int __cdecl HostWriteMemory(void* dst, const void* src, size_t len);

static void InitUnpackedTvmpCriticalSections(HMODULE hExe) {
    // Unpacked 2011 CN A12 DNF_test.exe has TVMP-hooked routines (e.g. cls=0 dispatcher at 0x00434280 -> 0x01B80606)
    // whose TVMP CRITICAL_SECTIONs in 0x01B90000..0x01BF2000 (0x01BEEAF8, 0x01BEEB60, ...) are zeroed on disk.
    if ((uintptr_t)hExe != 0x00400000) return;
    const BYTE* disp = (const BYTE*)0x00434280;
    MEMORY_BASIC_INFORMATION mbi = { 0 };
    if (!VirtualQuery(disp, &mbi, sizeof(mbi)) || mbi.State != MEM_COMMIT) return;
    if (disp[0] == 0xE9 && disp[1] == 0x81 && disp[2] == 0xC3 && disp[3] == 0x74 && disp[4] == 0x01 &&
        disp[5] == 0x6E && disp[6] == 0x93 && disp[7] == 0x01) {
        // Restore the original 5-byte prologue (push ebp; mov ebp, esp; mov eax, ds:[0x01936E30])
        // so the unpacked A12 cls=0 dispatcher skips the broken TVMP integrity wrapper at 0x01B80606.
        static const BYTE origPrologue[5] = { 0x55, 0x8B, 0xEC, 0xA1, 0x30 };
        if (HostWriteMemory((void*)0x00434280, origPrologue, sizeof(origPrologue))) {
            HostLog("[core-a12][tvmp] Restored original 5-byte prologue at 0x00434280 (cls=0 notify dispatcher)");
        }
        HMODULE hNtdll = GetModuleHandleW(L"ntdll.dll");
        if (!hNtdll) return;
        int ok = 0;
        void* fnEnter = (void*)GetProcAddress(hNtdll, "RtlEnterCriticalSection");
        if (fnEnter && MH_CreateHook(fnEnter, (void*)h_RtlEnterCriticalSection, (void**)&o_RtlEnterCriticalSection) == MH_OK &&
            MH_EnableHook(fnEnter) == MH_OK) {
            ++ok;
        }
        void* fnTry = (void*)GetProcAddress(hNtdll, "RtlTryEnterCriticalSection");
        if (fnTry && MH_CreateHook(fnTry, (void*)h_RtlTryEnterCriticalSection, (void**)&o_RtlTryEnterCriticalSection) == MH_OK &&
            MH_EnableHook(fnTry) == MH_OK) {
            ++ok;
        }
        HostLog("[core-a12][tvmp] Installed %d/2 ntdll critical-section lazy-init hooks for unpacked A12 TVMP", ok);

        // Initialize the 4 VC6 std::_Tree static globals in 0x01B90000..0x01BF2000 whose CRT
        // static constructors (0x01BEB004..0x01BEB010) were skipped in the unpacked dump.
        struct Vc6TreeNode {
            Vc6TreeNode* left;
            Vc6TreeNode* parent;
            Vc6TreeNode* right;
            DWORD value;
            DWORD color; // 0 = Red (head), 1 = Black (nil)
        };
        static Vc6TreeNode s_nilNode = { NULL, NULL, NULL, 0, 1 };
        static Vc6TreeNode s_headNodes[4] = {};
        static const uintptr_t kTreeAddrs[4] = { 0x01BEEA50, 0x01BEEA90, 0x01BEEAD0, 0x01BEEBA8 };
        Vc6TreeNode** pNilPtr = (Vc6TreeNode**)0x01BEEAB0;
        DWORD* pNilRefs = (DWORD*)0x01BEEAAC;
        if (*pNilPtr == NULL) {
            *pNilPtr = &s_nilNode;
            *pNilRefs = 4;
        }
        int treesInit = 0;
        for (int i = 0; i < 4; ++i) {
            BYTE* tree = (BYTE*)kTreeAddrs[i];
            Vc6TreeNode** pHead = (Vc6TreeNode**)(tree + 4);
            if (*pHead == NULL) {
                s_headNodes[i].left = &s_headNodes[i];
                s_headNodes[i].parent = *pNilPtr;
                s_headNodes[i].right = &s_headNodes[i];
                s_headNodes[i].value = 0;
                s_headNodes[i].color = 0;
                *pHead = &s_headNodes[i];
                *(DWORD*)(tree + 0x0C) = 0;
                ++treesInit;
            }
        }
        HostLog("[core-a12][tvmp] Auto-initialized %d/4 unpacked static tree headers", treesInit);
    }
}

static LONG CALLBACK A12VectoredLogger(EXCEPTION_POINTERS* ep) {
    if (!ep || !ep->ExceptionRecord || !ep->ContextRecord) return EXCEPTION_CONTINUE_SEARCH;
    DWORD code = ep->ExceptionRecord->ExceptionCode;
    if (code != EXCEPTION_ACCESS_VIOLATION &&
        code != EXCEPTION_ILLEGAL_INSTRUCTION &&
        code != EXCEPTION_PRIV_INSTRUCTION &&
        code != EXCEPTION_INT_DIVIDE_BY_ZERO &&
        code != EXCEPTION_STACK_OVERFLOW &&
        code != EXCEPTION_ARRAY_BOUNDS_EXCEEDED) {
        return EXCEPTION_CONTINUE_SEARCH;
    }
    if (InterlockedIncrement(&g_vehLogged) <= 16) {
        char loc[MAX_PATH + 32] = { 0 };
        FormatModuleOffset(ep->ExceptionRecord->ExceptionAddress, loc, sizeof(loc));
        CONTEXT* c = ep->ContextRecord;
        ULONG_PTR info0 = ep->ExceptionRecord->NumberParameters > 0 ? ep->ExceptionRecord->ExceptionInformation[0] : 0;
        ULONG_PTR info1 = ep->ExceptionRecord->NumberParameters > 1 ? ep->ExceptionRecord->ExceptionInformation[1] : 0;
        HostLog("[core-a12][VEH] code=0x%08lX at=%s (0x%p) info0=0x%lX info1=0x%lX eax=%08lX ebx=%08lX ecx=%08lX edx=%08lX esi=%08lX edi=%08lX ebp=%08lX esp=%08lX",
            (unsigned long)code, loc, ep->ExceptionRecord->ExceptionAddress,
            (unsigned long)info0, (unsigned long)info1,
            (unsigned long)c->Eax, (unsigned long)c->Ebx, (unsigned long)c->Ecx, (unsigned long)c->Edx,
            (unsigned long)c->Esi, (unsigned long)c->Edi, (unsigned long)c->Ebp, (unsigned long)c->Esp);
        char framesBuf[1024] = { 0 };
        size_t framesPos = 0;
        uintptr_t ebp = (uintptr_t)c->Ebp;
        for (int f = 0; f < 8; ++f) {
            if (ebp < 0x10000 || ebp > 0x7FFF0000 || (ebp & 3)) break;
            MEMORY_BASIC_INFORMATION mbi = { 0 };
            if (!VirtualQuery((void*)ebp, &mbi, sizeof(mbi)) || mbi.State != MEM_COMMIT) break;
            uintptr_t nextEbp = *(const uintptr_t*)ebp;
            uintptr_t retAddr = *(const uintptr_t*)(ebp + 4);
            char floc[MAX_PATH + 32] = { 0 };
            FormatModuleOffset((const void*)retAddr, floc, sizeof(floc));
            HostLog("[core-a12][VEH]   frame[%d] ret=%s (0x%08lX)", f, floc, (unsigned long)retAddr);
            int fn = _snprintf(framesBuf + framesPos, sizeof(framesBuf) - framesPos,
                "frame[%d]=%s (0x%08lX)\r\n", f, floc, (unsigned long)retAddr);
            if (fn > 0 && framesPos + (size_t)fn < sizeof(framesBuf)) framesPos += (size_t)fn;
            if (nextEbp <= ebp) break;
            ebp = nextEbp;
        }
        if (InterlockedCompareExchange(&g_crashUploaderSpawned, 1, 0) == 0) {
            wchar_t gameRoot[MAX_PATH] = { 0 };
            if (GetModuleFileNameW(NULL, gameRoot, MAX_PATH) > 0) {
                wchar_t* slash = NULL;
                for (wchar_t* p = gameRoot; *p; ++p) {
                    if (*p == L'\\' || *p == L'/') slash = p;
                }
                if (slash) {
                    *slash = L'\0';
                    SYSTEMTIME st;
                    GetLocalTime(&st);
                    DWORD pid = GetCurrentProcessId();
                    wchar_t pendingPath[MAX_PATH + 48] = { 0 };
                    _snwprintf(pendingPath, MAX_PATH + 47, L"%s\\plugins\\crash_pending.log", gameRoot);
                    char pendingBuf[2048] = { 0 };
                    int pn = _snprintf(pendingBuf, sizeof(pendingBuf) - 1,
                        "time=%04u-%02u-%02u %02u:%02u:%02u.%03u\r\n"
                        "pid=%lu\r\n"
                        "code=0x%08lX\r\n"
                        "at=%s\r\n"
                        "addr=0x%p\r\n"
                        "info0=0x%lX info1=0x%lX\r\n"
                        "regs=eax=%08lX ebx=%08lX ecx=%08lX edx=%08lX esi=%08lX edi=%08lX ebp=%08lX esp=%08lX\r\n"
                        "%s",
                        st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond, st.wMilliseconds,
                        (unsigned long)pid, (unsigned long)code, loc, ep->ExceptionRecord->ExceptionAddress,
                        (unsigned long)info0, (unsigned long)info1,
                        (unsigned long)c->Eax, (unsigned long)c->Ebx, (unsigned long)c->Ecx, (unsigned long)c->Edx,
                        (unsigned long)c->Esi, (unsigned long)c->Edi, (unsigned long)c->Ebp, (unsigned long)c->Esp,
                        framesBuf);
                    if (pn > 0) {
                        HANDLE hf = CreateFileW(pendingPath, GENERIC_WRITE, FILE_SHARE_READ, NULL,
                            CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
                        if (hf != INVALID_HANDLE_VALUE) {
                            DWORD written = 0;
                            WriteFile(hf, pendingBuf, (DWORD)pn, &written, NULL);
                            FlushFileBuffers(hf);
                            CloseHandle(hf);
                        }
                    }
                    wchar_t launcherPath[MAX_PATH + 48] = { 0 };
                    _snwprintf(launcherPath, MAX_PATH + 47, L"%s\\DNFLauncher.exe", gameRoot);
                    DWORD attr = o_GetFileAttributesW ? o_GetFileAttributesW(launcherPath) : GetFileAttributesW(launcherPath);
                    if (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY)) {
                        wchar_t cmdLine[MAX_PATH + 128] = { 0 };
                        _snwprintf(cmdLine, MAX_PATH + 127,
                            L"\"%s\" --upload-crash --wait-pid=%lu --trigger=veh",
                            launcherPath, (unsigned long)pid);
                        STARTUPINFOW si;
                        PROCESS_INFORMATION pi;
                        ZeroMemory(&si, sizeof(si));
                        ZeroMemory(&pi, sizeof(pi));
                        si.cb = sizeof(si);
                        if (CreateProcessW(launcherPath, cmdLine, NULL, NULL, FALSE,
                                CREATE_NO_WINDOW, NULL, gameRoot, &si, &pi)) {
                            CloseHandle(pi.hThread);
                            CloseHandle(pi.hProcess);
                            HostLog("[core-a12][VEH] Spawned DNFLauncher.exe --upload-crash (wait-pid=%lu)", (unsigned long)pid);
                        }
                    }
                }
            }
        }
        if ((uintptr_t)ep->ExceptionRecord->ExceptionAddress == 0x01B08900) {
            static const uintptr_t kGlobals[] = {
                0x01BEC890, 0x01BEC898, 0x01BEB450, 0x01BEB3CC,
                0x01BEB4A4, 0x01BEB404, 0x01BED748, 0x0187F25C,
                0x01A73A0C, 0x01BEB368, 0x0181A930
            };
            char gbuf[512] = { 0 };
            size_t pos = 0;
            for (size_t i = 0; i < sizeof(kGlobals) / sizeof(kGlobals[0]); ++i) {
                DWORD val = 0;
                SafeReadDword(kGlobals[i], &val);
                int n = _snprintf(gbuf + pos, sizeof(gbuf) - pos, "%08lX=%08lX ",
                    (unsigned long)kGlobals[i], (unsigned long)val);
                if (n > 0 && pos + (size_t)n < sizeof(gbuf)) pos += (size_t)n;
            }
            HostLog("[core-a12][diag] globals: %s", gbuf);
            uintptr_t ebp0 = (uintptr_t)c->Ebp;
            DWORD a8 = 0, aC = 0, a10 = 0, a14 = 0;
            SafeReadDword(ebp0 + 0x08, &a8);
            SafeReadDword(ebp0 + 0x0C, &aC);
            SafeReadDword(ebp0 + 0x10, &a10);
            SafeReadDword(ebp0 + 0x14, &a14);
            HostLog("[core-a12][diag] 01B08900 args: [ebp+8]=%08lX [ebp+C]=%08lX [ebp+10]=%08lX [ebp+14]=%08lX",
                (unsigned long)a8, (unsigned long)aC, (unsigned long)a10, (unsigned long)a14);
            // Dump stack words from esp..esp+0x90
            uintptr_t sp = (uintptr_t)c->Esp;
            for (uintptr_t off = 0; off < 0xA0; off += 0x20) {
                DWORD w[8] = { 0 };
                for (int j = 0; j < 8; ++j) SafeReadDword(sp + off + j * 4, &w[j]);
                HostLog("[core-a12][diag] esp+%02lX: %08lX %08lX %08lX %08lX %08lX %08lX %08lX %08lX",
                    (unsigned long)off,
                    (unsigned long)w[0], (unsigned long)w[1], (unsigned long)w[2], (unsigned long)w[3],
                    (unsigned long)w[4], (unsigned long)w[5], (unsigned long)w[6], (unsigned long)w[7]);
            }
        }
    }
    return EXCEPTION_CONTINUE_SEARCH;
}

// ============================================================================
// Minimal Host API
// ============================================================================
static HWND __cdecl HostGetGameHwnd(void) {
    if (g_gameHwnd && IsWindow(g_gameHwnd)) return g_gameHwnd;
    return NULL;
}

static int __cdecl HostWriteMemory(void* dst, const void* src, size_t len) {
    if (!dst || !src || len == 0) return 0;
    DWORD oldProt = 0;
    if (!VirtualProtect(dst, len, PAGE_EXECUTE_READWRITE, &oldProt)) return 0;
    memcpy(dst, src, len);
    VirtualProtect(dst, len, oldProt, &oldProt);
    FlushInstructionCache(GetCurrentProcess(), dst, len);
    return 1;
}

static int __cdecl HostInstallJumpHook(void* target, void* detour, void** outTrampoline, size_t stolenLen) {
    if (!target || !detour || stolenLen < 5) return 0;
    BYTE* tgt = (BYTE*)target;
    BYTE* tramp = (BYTE*)VirtualAlloc(NULL, stolenLen + 16, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE);
    if (!tramp) return 0;
    memcpy(tramp, tgt, stolenLen);
    tramp[stolenLen] = 0xE9;
    *(int32_t*)(tramp + stolenLen + 1) = (int32_t)((tgt + stolenLen) - (tramp + stolenLen + 5));
    FlushInstructionCache(GetCurrentProcess(), tramp, stolenLen + 16);

    BYTE patch[32];
    if (stolenLen > sizeof(patch)) {
        VirtualFree(tramp, 0, MEM_RELEASE);
        return 0;
    }
    patch[0] = 0xE9;
    *(int32_t*)(patch + 1) = (int32_t)((BYTE*)detour - (tgt + 5));
    for (size_t i = 5; i < stolenLen; ++i) patch[i] = 0x90;
    if (!HostWriteMemory(tgt, patch, stolenLen)) {
        VirtualFree(tramp, 0, MEM_RELEASE);
        return 0;
    }
    if (outTrampoline) *outTrampoline = tramp;
    return 1;
}

static int __cdecl NoopRegEsc(const wchar_t*, const wchar_t*, int, DNFEscMenuCallback, void*) { return 0; }
static void __cdecl NoopStrInt(const wchar_t*, int) {}
static void __cdecl NoopStr(const wchar_t*) {}
static void __cdecl NoopGmCb(DNFGmAuthCallback, void*) {}
static void __cdecl NoopGetGm(DNFGmAuthState* outState) { if (outState) memset(outState, 0, sizeof(*outState)); }
static int __cdecl NoopRegLayer(const wchar_t*, DNFCanvasRenderCallback, DNFCanvasInputCallback, void*) { return 0; }
static int __cdecl NoopIsVisible(const wchar_t*) { return 0; }
static void __cdecl NoopMarkRect(const DNFCanvasCtx*, int, int, int, int, uint8_t) {}
static void __cdecl NoopFrame(const DNFCanvasCtx*, int, int, int, int, const wchar_t*, int) {}
static void __cdecl NoopPanel(const DNFCanvasCtx*, int, int, int, int, COLORREF, COLORREF) {}
static void __cdecl NoopBtn(const DNFCanvasCtx*, int, int, int, int, const wchar_t*, int, int, int) {}
static void __cdecl NoopTab(const DNFCanvasCtx*, int, int, int, int, const wchar_t*, int, int) {}
static void __cdecl NoopChk(const DNFCanvasCtx*, int, int, int, int, const wchar_t*, int, int) {}
static void __cdecl NoopEdit(const DNFCanvasCtx*, int, int, int, int, const wchar_t*, const wchar_t*, int) {}
static void __cdecl NoopText(const DNFCanvasCtx*, int, int, int, int, const wchar_t*, COLORREF, UINT, int) {}
static int __cdecl NoopRegPopup(int, DNFNativePopupCreateCallback, DNFNativePopupActionCallback, void*) { return 0; }
static int __cdecl NoopOpenPopup(int) { return 0; }
static int __cdecl NoopResizePopup(void*, int, int) { return 0; }
static void* __cdecl NoopAddBtn(void*, int, const wchar_t*, int, int, int, int) { return NULL; }
static int __cdecl NoopSetBtnText(void*, const wchar_t*) { return 0; }
static void* __cdecl NoopAddEdit(void*, int, const wchar_t*, int, int, int, int) { return NULL; }
static void __cdecl NoopSetVis(void*, int) {}
static int __cdecl NoopGetText(void*, wchar_t*, int) { return 0; }
static int __cdecl NoopSetText(void*, const wchar_t*) { return 0; }
static void __cdecl NoopImg(const DNFCanvasCtx*, const wchar_t*, int, int, int, int, int) {}
static void __cdecl NoopInt(int) {}

static DNFPluginHostApi g_hostApi = {
    DNF_PLUGIN_API_VERSION,
    sizeof(DNFPluginHostApi),
    HostLog,
    HostGetGameHwnd,
    NoopRegEsc,
    NoopStrInt,
    NoopStr,
    NoopGmCb,
    NoopGetGm,
    HostWriteMemory,
    HostInstallJumpHook,
    NoopRegLayer,
    NoopStrInt,
    NoopIsVisible,
    NoopStr,
    NoopMarkRect,
    NoopFrame,
    NoopPanel,
    NoopBtn,
    NoopTab,
    NoopChk,
    NoopEdit,
    NoopText,
    NoopRegPopup,
    NoopOpenPopup,
    NoopResizePopup,
    NoopAddBtn,
    NoopSetBtnText,
    NoopAddEdit,
    NoopSetVis,
    NoopGetText,
    NoopSetText,
    NoopImg,
    NoopInt
};

static volatile LONG g_initialized = 0;

extern "C" const DNFPluginHostApi* __cdecl DNFPluginCoreInit(void) {
    if (InterlockedExchange(&g_initialized, 1) == 0) {
        AddVectoredExceptionHandler(1, A12VectoredLogger);
        TersafeStubInit();
        InstallTersafeApiHooks();

        HMODULE hExe = GetModuleHandleW(NULL);
        InitUnpackedTvmpCriticalSections(hExe);
        InstallDiagHooks(hExe);
        wchar_t exePath[MAX_PATH] = { 0 };
        GetModuleFileNameW(hExe, exePath, MAX_PATH);
        char utf8Exe[MAX_PATH * 2] = { 0 };
        WideCharToMultiByte(CP_UTF8, 0, exePath, -1, utf8Exe, sizeof(utf8Exe), NULL, NULL);
        HostLog("[core-a12] DNFPluginCoreInit ready (host=%s, base=%p, tersafe-stub=ON, no A5 patches)", utf8Exe, hExe);
    }
    return &g_hostApi;
}

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) {
        g_hSelf = hModule;
        InitializeCriticalSection(&g_cs);
        InitPluginsDir(hModule);
        DisableThreadLibraryCalls(hModule);
    } else if (reason == DLL_PROCESS_DETACH) {
        DeleteCriticalSection(&g_cs);
    }
    return TRUE;
}
