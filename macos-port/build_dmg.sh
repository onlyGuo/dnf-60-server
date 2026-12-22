#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="DNF60怀旧服.app"
APP_DIR="$ROOT/dist/$APP_NAME"
DMG_STAGING="$ROOT/dist/dmg-staging"
DMG_OUT="$ROOT/dist/DNF60-macOS-1.0.0.dmg"
SIGN_ID="${SIGN_ID:-Developer ID Application: Shengkai Guo (X74QZ8ZN4K)}"
WINE_SRC="$ROOT/wine-cx24/wswine.bundle"
WINE_EXTRA_LIB="$ROOT/wine/Wine Staging.app/Contents/Resources/wine/lib"
GAME_SRC="${GAME_SRC:-$ROOT/../client-patch-ch12}"
ENTITLEMENTS="$ROOT/entitlements.plist"

echo "=== 1. Assembling $APP_NAME ==="
rm -rf "$APP_DIR" "$DMG_STAGING" "$DMG_OUT"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources/Wine" "$APP_DIR/Contents/Resources/Game"

cp "$ROOT/Info.plist" "$APP_DIR/Contents/Info.plist"
cp "$ROOT/build/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
cp "$ROOT/build/DNF60Launcher" "$APP_DIR/Contents/MacOS/DNF60Launcher"
chmod +x "$APP_DIR/Contents/MacOS/DNF60Launcher"

echo "=== 2. Copying CrossOver 24.0.7 Wine runtime (excluding unused gecko/mono) ==="
# Copy bin and lib preserving symlinks
ditto "$WINE_SRC/bin" "$APP_DIR/Contents/Resources/Wine/bin"
ditto "$WINE_SRC/lib" "$APP_DIR/Contents/Resources/Wine/lib"
# Bundle shared runtime dylibs (FreeType, GnuTLS, libinotify, libintl, MoltenVK, SDL2, GStreamer) required by CX 24.0.7
ditto "$WINE_EXTRA_LIB" "$APP_DIR/Contents/Resources/Wine/lib"
# Restore CX 24.0.7 wine DLL/so tree on top so CX 24.0.7 wins over Wine Staging 11.23
rm -rf "$APP_DIR/Contents/Resources/Wine/lib/wine"
ditto "$WINE_SRC/lib/wine" "$APP_DIR/Contents/Resources/Wine/lib/wine"
mkdir -p "$APP_DIR/Contents/Resources/Wine/share/wine"
[ -d "$WINE_SRC/share/vulkan" ] && ditto "$WINE_SRC/share/vulkan" "$APP_DIR/Contents/Resources/Wine/share/vulkan"
[ -d "$WINE_SRC/share/wine/fonts" ] && ditto "$WINE_SRC/share/wine/fonts" "$APP_DIR/Contents/Resources/Wine/share/wine/fonts"
[ -d "$WINE_SRC/share/wine/nls" ] && ditto "$WINE_SRC/share/wine/nls" "$APP_DIR/Contents/Resources/Wine/share/wine/nls"
[ -d "$WINE_SRC/share/wine/winmd" ] && ditto "$WINE_SRC/share/wine/winmd" "$APP_DIR/Contents/Resources/Wine/share/wine/winmd"
[ -f "$WINE_SRC/share/wine/wine.inf" ] && cp "$WINE_SRC/share/wine/wine.inf" "$APP_DIR/Contents/Resources/Wine/share/wine/wine.inf"

echo "=== 3. Copying game patch files only (full resources downloaded by launcher) ==="
# Default DMG includes launcher + Wine runtime + client-patch-ch12 patch files only (~55 MB).
# Launcher automatically downloads the remaining game resources from the server with resume + SHA-256.
ditto "$GAME_SRC" "$APP_DIR/Contents/Resources/Game"
rm -f "$APP_DIR/Contents/Resources/Game/.DS_Store" \
      "$APP_DIR/Contents/Resources/Game/.manifest.json" \
      "$APP_DIR/Contents/Resources/Game/manifest.json" \
      "$APP_DIR/Contents/Resources/Game/make-manifest.ps1" \
      "$APP_DIR/Contents/Resources/Game/plugins/plugins.log" \
      "$APP_DIR/Contents/Resources/Game/launcher.cache"
find "$APP_DIR/Contents/Resources/Game" -name "*.part" -o -name ".DS_Store" -delete

echo "=== 3b. Patching winemac.so to prevent macOS display resolution drop ==="
WINEMAC_SO="$APP_DIR/Contents/Resources/Wine/lib/wine/x86_64-unix/winemac.so"
python3 -c "
p = '$WINEMAC_SO'
with open(p, 'rb') as f:
    b = bytearray(f.read())
for off in (0x9f23, 0xa078):
    if off + 5 <= len(b) and b[off] == 0xe8:
        b[off:off+5] = b'\xb8\xe8\x03\x00\x00'  # mov eax, 1000 (kCGErrorFailure)
with open(p, 'wb') as f:
    f.write(b)
print('Patched _CGDisplaySetDisplayMode calls in winemac.so')
"

echo "=== 4. Signing all nested Mach-O binaries inside Wine (Developer ID + hardened runtime) ==="
# Remove quarantine / extended attributes that break codesign
xattr -cr "$APP_DIR"

# Find and sign Mach-O files inside Resources/Wine (dylibs, so, frameworks, executables)
# Sign innermost files first, skipping PE32/PE32+ Windows DLLs/EXEs!
sign_if_macho() {
    local target="$1"
    if [ -L "$target" ]; then return; fi
    if [ ! -f "$target" ]; then return; fi
    if file -b "$target" | grep -q "Mach-O"; then
        local attempt
        for attempt in 1 2 3; do
            if codesign --force --sign "$SIGN_ID" --options runtime --entitlements "$ENTITLEMENTS" "$target" 2>/dev/null || \
               codesign --force --sign "$SIGN_ID" "$target" 2>/dev/null; then
                return 0
            fi
            sleep 1
        done
        echo "ERROR: failed to sign $target" >&2
        return 1
    fi
}

export -f sign_if_macho
export SIGN_ID ENTITLEMENTS

# Sign dylibs and .so modules inside Wine/lib (excluding GStreamer.framework which we sign properly below)
find "$APP_DIR/Contents/Resources/Wine/lib" -maxdepth 2 -type f \( -name "*.dylib" -o -name "*.so" \) -print0 | \
    while IFS= read -r -d '' f; do sign_if_macho "$f"; done

# Sign unix .so modules inside Wine/lib/wine/x86_64-unix
if [ -d "$APP_DIR/Contents/Resources/Wine/lib/wine/x86_64-unix" ]; then
    find "$APP_DIR/Contents/Resources/Wine/lib/wine/x86_64-unix" -type f -print0 | \
        while IFS= read -r -d '' f; do sign_if_macho "$f"; done
fi

# Sign GStreamer.framework binaries inside-out, then the framework itself
if [ -d "$APP_DIR/Contents/Resources/Wine/lib/GStreamer.framework" ]; then
    find "$APP_DIR/Contents/Resources/Wine/lib/GStreamer.framework" -type f \( -name "*.dylib" -o -name "*.so" -o -perm -111 \) -print0 | \
        while IFS= read -r -d '' f; do sign_if_macho "$f"; done
    # Main framework binary
    codesign --force --sign "$SIGN_ID" --options runtime --entitlements "$ENTITLEMENTS" \
        "$APP_DIR/Contents/Resources/Wine/lib/GStreamer.framework" 2>/dev/null || true
fi

# Sign all Mach-O executables in Wine bin (wine, wineserver, wine-preloader, cxntlm_auth, ps2pdf_gs, etc.)
find "$APP_DIR/Contents/Resources/Wine/bin" -maxdepth 1 -type f -print0 | \
    while IFS= read -r -d '' bin; do
        if file -b "$bin" | grep -q "Mach-O"; then
            codesign --force --sign "$SIGN_ID" --timestamp --options runtime --entitlements "$ENTITLEMENTS" "$bin"
        fi
    done

echo "=== 5. Signing main app bundle ==="
codesign --force --sign "$SIGN_ID" --timestamp --options runtime --entitlements "$ENTITLEMENTS" "$APP_DIR"
codesign --verify --verbose=2 "$APP_DIR"

echo "=== 6. Creating signed DMG ==="
mkdir -p "$DMG_STAGING"
ditto "$APP_DIR" "$DMG_STAGING/$APP_NAME"
ln -s /Applications "$DMG_STAGING/Applications"

cat > "$DMG_STAGING/使用说明.txt" <<'EOF'
DNF 60 怀旧服 macOS 版（在线登录器 + 补丁）
==============================================

安装方法：
1. 将「DNF60怀旧服.app」拖入「Applications（应用程序）」文件夹。
2. 打开应用程序中的「DNF 60 怀旧服」。
3. 首次启动会自动将内置补丁初始化到：
   ~/Library/Application Support/DNF60/game/
   并自动从服务器在线下载全部剩余游戏资源（约 2.7 GB，支持断点续传与 SHA-256 校验）。
4. 下载完成后输入账号密码，点击「开始游戏」即可！

说明：
- 本安装包仅内置登录器、A12 客户端补丁与 CrossOver 24.0.7 Wine 运行环境，无需额外安装 Homebrew 或 Wine。
- Apple Silicon（M1/M2/M3/M4）Mac 需要 Rosetta 2 支持，如未安装请在终端执行：
  softwareupdate --install-rosetta --agree-to-license
- 默认独立窗口模式，可在「设置」中切换虚拟桌面、分辨率或 Direct3D 渲染后端。
EOF

hdiutil create -volname "DNF 60 怀旧服" \
    -srcfolder "$DMG_STAGING" \
    -ov -format UDZO \
    -imagekey zlib-level=5 \
    "$DMG_OUT"

echo "=== 7. Signing DMG ==="
codesign --force --sign "$SIGN_ID" "$DMG_OUT"
codesign --verify --verbose=2 "$DMG_OUT"

rm -rf "$DMG_STAGING"
echo "=== DONE ==="
ls -lh "$DMG_OUT"
du -sh "$APP_DIR"
