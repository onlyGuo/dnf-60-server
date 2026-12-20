#pragma once
#include <windows.h>
#include <stdint.h>

#define DNF_PLUGIN_API_VERSION 4
#define DNF_CANVAS_W 640
#define DNF_CANVAS_H 480

#ifdef __cplusplus
extern "C" {
#endif

typedef struct DNFGmAuthState {
    int32_t isGm;
    uint32_t accountId;
    uint32_t characNo;
    char token[64];
} DNFGmAuthState;

typedef struct DNFCanvasCtx {
    HDC hdc;
    uint32_t* pixels; // 640x480 BGRA top-down DIB pixels
    int width;        // 640
    int height;       // 480
    int mouseX;       // current mouse X in 640x480 game coords
    int mouseY;       // current mouse Y in 640x480 game coords
    int mouseDown;    // 1 if left mouse button is currently down
    uint32_t tickMs;  // GetTickCount()
} DNFCanvasCtx;

typedef void (__cdecl *DNFEscMenuCallback)(void* userData);
typedef void (__cdecl *DNFGmAuthCallback)(int isGm, uint32_t accountId, uint32_t characNo, const char* token, void* userData);
typedef void (__cdecl *DNFNativePopupCreateCallback)(void* popup, void* userData);
typedef void (__cdecl *DNFNativePopupActionCallback)(int actionId, void* userData);

// In-game canvas layer callbacks (executed on game main/render thread, 640x480 coordinates)
typedef void (__cdecl *DNFCanvasRenderCallback)(const DNFCanvasCtx* ctx, void* userData);
// Return 1 if the input event was consumed by this layer (swallows event from game & lower layers)
typedef int  (__cdecl *DNFCanvasInputCallback)(UINT msg, WPARAM wParam, LPARAM lParam, int mx, int my, void* userData);

typedef struct DNFPluginHostApi {
    uint32_t apiVersion;
    uint32_t structSize;

    // v1 APIs
    void (__cdecl *Log)(const char* fmt, ...);
    HWND (__cdecl *GetGameHwnd)(void);

    int  (__cdecl *RegisterEscMenuButton)(const wchar_t* id, const wchar_t* label, int visible, DNFEscMenuCallback cb, void* userData);
    void (__cdecl *SetEscMenuButtonVisible)(const wchar_t* id, int visible);
    void (__cdecl *UnregisterEscMenuButton)(const wchar_t* id);

    void (__cdecl *RegisterGmAuthCallback)(DNFGmAuthCallback cb, void* userData);
    void (__cdecl *GetGmAuthState)(DNFGmAuthState* outState);

    int  (__cdecl *WriteMemory)(void* dst, const void* src, size_t len);
    int  (__cdecl *InstallJumpHook)(void* target, void* detour, void** outTrampoline, size_t stolenLen);

    // v2 APIs: Native In-Game Direct3D Canvas Layer & DNF-Styled UI Helpers (NO external Win32 HWNDs!)
    int  (__cdecl *RegisterCanvasLayer)(const wchar_t* id, DNFCanvasRenderCallback renderCb, DNFCanvasInputCallback inputCb, void* userData);
    void (__cdecl *SetCanvasLayerVisible)(const wchar_t* id, int visible);
    int  (__cdecl *IsCanvasLayerVisible)(const wchar_t* id);
    void (__cdecl *BringCanvasLayerToFront)(const wchar_t* id);

    // Shared DNF-Native In-Game Widget Drawing Helpers
    void (__cdecl *MarkRectAlpha)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, uint8_t alpha);
    void (__cdecl *DrawDnfFrame)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, const wchar_t* title, int hoverClose);
    void (__cdecl *DrawDnfPanel)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, COLORREF bg, COLORREF border);
    void (__cdecl *DrawDnfButton)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, const wchar_t* label, int hover, int pressed, int style);
    void (__cdecl *DrawDnfTab)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, const wchar_t* label, int active, int hover);
    void (__cdecl *DrawDnfCheckbox)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, const wchar_t* label, int checked, int hover);
    void (__cdecl *DrawDnfEditBox)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, const wchar_t* text, const wchar_t* placeholder, int focused);
    void (__cdecl *DrawDnfText)(const DNFCanvasCtx* ctx, int x, int y, int w, int h, const wchar_t* text, COLORREF color, UINT dtFlags, int bold);

    // v3 APIs: controls created and managed by DNF's native UI system.
    int  (__cdecl *RegisterNativePopup)(int windowId, DNFNativePopupCreateCallback createCb, DNFNativePopupActionCallback actionCb, void* userData);
    int  (__cdecl *OpenNativePopup)(int windowId);
    int  (__cdecl *ResizeNativePopup)(void* popup, int w, int h);
    void* (__cdecl *AddNativePopupButton)(void* popup, int actionId, const wchar_t* label, int x, int y, int w, int h);
    int  (__cdecl *SetNativePopupButtonText)(void* button, const wchar_t* label);
    void* (__cdecl *AddNativeEditBox)(void* popup, int controlId, const wchar_t* initialText, int x, int y, int w, int h);
    void (__cdecl *SetNativeControlVisible)(void* control, int visible);
    int  (__cdecl *GetNativeEditText)(void* edit, wchar_t* outText, int cchText);
    int  (__cdecl *SetNativeEditText)(void* edit, const wchar_t* text);

    // v4 API: draw a client IMG frame through DNF's own image manager and renderer.
    void (__cdecl *DrawDnfImgSprite)(const DNFCanvasCtx* ctx, const wchar_t* imgPath, int frame, int x, int y, int w, int h);
    // v5 API: block game DirectInput/CNInput hotkeys while typing in a plugin edit box
    void (__cdecl *SetTextInputActive)(int active);
} DNFPluginHostApi;

typedef const DNFPluginHostApi* (__cdecl *PFN_DNFPluginCoreInit)(void);
typedef int (__cdecl *PFN_DNFPluginInit)(const DNFPluginHostApi* host);

#ifdef __cplusplus
}
#endif
