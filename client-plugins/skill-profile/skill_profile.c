// A12 ch12, 32-bit Windows. Loaded through the project's DNFPluginInit ABI.
// Restore only the two native INI struct entries for this exact client.
// Neither the system DLLs nor the game files are modified.
#include <windows.h>
#include <stdint.h>
#include <string.h>
#include "../include/dnf_plugin_api.h"
_Static_assert(sizeof(void *) == 4, "A12 requires Win32");

static int matches_build(const BYTE *base) {
    if (!base || (uintptr_t)base != 0x400000) return 0;
    const IMAGE_DOS_HEADER *dos = (const IMAGE_DOS_HEADER *)base;
    if (dos->e_magic != IMAGE_DOS_SIGNATURE || dos->e_lfanew < 64 || dos->e_lfanew > 3072) return 0;
    const IMAGE_NT_HEADERS32 *nt=(const IMAGE_NT_HEADERS32 *)(base+dos->e_lfanew);
    if (nt->Signature!=IMAGE_NT_SIGNATURE || nt->FileHeader.Machine!=IMAGE_FILE_MACHINE_I386 ||
        nt->FileHeader.TimeDateStamp!=0x4df39824 || nt->OptionalHeader.SizeOfImage!=0x35eb000 ||
        nt->OptionalHeader.ImageBase!=0x400000) return 0;
    // Both private-profile wrappers are five-argument calls with an explicit size.
    const BYTE write_profile[]={0xff,0x15,0x28,0x53,0x0a,0x01,0x5d,0xc2,0x10,0};
    const BYTE read_profile[]={0xff,0x15,0x3c,0x53,0x0a,0x01,0x5d,0xc2,0x10,0};
    const BYTE skill_size[]={0x68,0xbc,0x01,0,0,0x68,0x10,0x69,0x93,0x01,0x6a,0x2c};
    return !memcmp(base+0x9ae307,write_profile,sizeof write_profile) &&
           !memcmp(base+0x9ae3c7,read_profile,sizeof read_profile) &&
           !memcmp(base+0x9b2b80,skill_size,sizeof skill_size);
}

#define NOTE(x) do {if(host->Log)host->Log("[a12-skill-config] " x);}while(0)
__declspec(dllexport) int __cdecl DNFPluginInit(const DNFPluginHostApi *host) {
    if (!host || host->apiVersion!=4 || host->structSize<sizeof(*host) || !host->WriteMemory) return 0;
    BYTE *base=(BYTE *)GetModuleHandleW(NULL);
    if(!matches_build(base)){NOTE("skipped: different client build");return 0;}
    HMODULE k=GetModuleHandleW(L"kernel32.dll");
    if (!k) return 0;
    const FARPROC strA=GetProcAddress(k,"WritePrivateProfileStringA");
    const FARPROC getA=GetProcAddress(k,"GetPrivateProfileStructA");
    const FARPROC putW=GetProcAddress(k,"WritePrivateProfileStructW");
    const FARPROC getW=GetProcAddress(k,"GetPrivateProfileStructW");
    FARPROC *const save=(FARPROC *)(base+0xca5328);
    FARPROC *const load=(FARPROC *)(base+0xca533c);
    if (!strA || !getA || !putW || !getW ||
        *(FARPROC *)(base+0xca5324)!=GetProcAddress(k,"WritePrivateProfileStringW") ||
        *(FARPROC *)(base+0xca5338)!=GetProcAddress(k,"GetPrivateProfileIntW")) {
        NOTE("skipped: unsupported configuration imports");return 0;
    }
    if (*save==putW && *load==getW){NOTE("already correct");return 1;}
    if (*save!=strA || *load!=getA){NOTE("skipped: profile API changed");return 0;}
    // Use only the host's documented API at startup. Targets are OS exports, not plugin callbacks.
    if (!host->WriteMemory(save,&putW,sizeof putW) || *save!=putW){
        NOTE("save binding failed");return 0;
    }
    if (!host->WriteMemory(load,&getW,sizeof getW) || *load!=getW){
        host->WriteMemory(save,&strA,sizeof strA);
        NOTE("load binding failed; reverted save");return 0;
    }
    NOTE("ready: Unicode profile struct save and load");
    return 1;
}
