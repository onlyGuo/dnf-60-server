@echo off
setlocal
call "D:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars32.bat"
if errorlevel 1 exit /b 1

set "SDK=D:\Windows Kits\10"
set "SDKVER=10.0.22621.0"
set "INCLUDE=%INCLUDE%;%SDK%\Include\%SDKVER%\ucrt;%SDK%\Include\%SDKVER%\um;%SDK%\Include\%SDKVER%\shared"
set "LIB=%LIB%;%SDK%\Lib\%SDKVER%\ucrt\x86;%SDK%\Lib\%SDKVER%\um\x86"

pushd "%~dp0.."
set "SRC=%CD%\client-plugins"
set "MH=%SRC%\minhook"
set "PLUG=%CD%\plugins"
if not exist "%PLUG%" mkdir "%PLUG%"
if not exist "%SRC%\build" mkdir "%SRC%\build"

echo Building A12 plugins\core.dll (minimal baseline + TerSafe stub)
cl /nologo /c /O2 /MT /utf-8 /D_CRT_SECURE_NO_WARNINGS /I"%MH%\include" /Fo"%SRC%\build\\" "%MH%\src\buffer.c" "%MH%\src\hook.c" "%MH%\src\trampoline.c" "%MH%\src\hde\hde32.c"
if errorlevel 1 exit /b 1

cl /nologo /LD /O2 /MT /EHsc /utf-8 /DUNICODE /D_UNICODE /D_CRT_SECURE_NO_WARNINGS /I"%MH%\include" /Fo"%SRC%\build\\" "%SRC%\core_a12.cpp" "%SRC%\build\buffer.obj" "%SRC%\build\hook.obj" "%SRC%\build\trampoline.obj" "%SRC%\build\hde32.obj" /Fe"%PLUG%\core.dll" user32.lib kernel32.lib /link /DEF:"%SRC%\core_a12.def" /IMPLIB:"%SRC%\build\core.lib"
if errorlevel 1 exit /b 1

echo BUILD OK
dir "%PLUG%\core.dll"
dumpbin /exports "%PLUG%\core.dll"
popd
