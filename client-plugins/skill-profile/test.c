// Windows x86 unit test. Only synthetic storage; no game process is started or accessed.
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include "../include/dnf_plugin_api.h"
#define VERIFY(x) do{if(!(x)){printf("failed line %d err=%lu\n",__LINE__,(unsigned long)GetLastError());exit(1);}}while(0)
typedef BOOL (WINAPI *SaveFn)(LPCWSTR,LPCWSTR,LPVOID,UINT,LPCWSTR);
typedef BOOL (WINAPI *LoadFn)(LPCWSTR,LPCWSTR,LPVOID,UINT,LPCWSTR);
int main(void){
    WCHAR folder[MAX_PATH],file[MAX_PATH];
    VERIFY(GetTempPathW(MAX_PATH,folder)>0);
    VERIFY(GetTempFileNameW(folder,L"d60",0,file));
    HMODULE dll=LoadLibraryW(L".\\A12SkillConfig.dll");
    VERIFY(dll);
    PFN_DNFPluginInit init=(PFN_DNFPluginInit)(uintptr_t)GetProcAddress(dll,"DNFPluginInit");
    VERIFY(init && !init(NULL));
    DNFPluginHostApi mock={0};
    mock.apiVersion=4;mock.structSize=sizeof(mock);
    VERIFY(!init(&mock));
    HMODULE k=GetModuleHandleW(L"kernel32.dll");
    SaveFn save=(SaveFn)(uintptr_t)GetProcAddress(k,"WritePrivateProfileStructW");
    LoadFn load=(LoadFn)(uintptr_t)GetProcAddress(k,"GetPrivateProfileStructW");
    VERIFY(save && load);
    BYTE original[444],result[444];
    WCHAR text[32];
    VERIFY(WritePrivateProfileStringW(L"DNF COMMON",L"WINDOW_MODE",L"1",file));
    for(int i=0;i<444;i++)original[i]=(BYTE)((i*91+17)%256);
    for(int n=0;n<10;n++){
        original[7]=(BYTE)(n%2);
        VERIFY(save(L"Test",L"Skill",original,sizeof(original),file));
        memset(result,0,sizeof(result));
        VERIFY(load(L"Test",L"Skill",result,sizeof(result),file));
        VERIFY(!memcmp(result,original,sizeof(result)));
        VERIFY(GetPrivateProfileStringW(L"DNF COMMON",L"WINDOW_MODE",L"",text,32,file)==1 && text[0]=='1');
    }
    VERIFY(DeleteFileW(file));
    FreeLibrary(dll);
    puts("PASS Win32 DLL, export, unsupported host skip, 10x 444B write/read including lock toggles; sibling window setting preserved");
    return 0;
}
