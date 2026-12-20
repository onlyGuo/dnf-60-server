@echo off
rem Build netfix.dll (32-bit) with Visual Studio. Output: client-plugins\dist\netfix.dll
setlocal
call "D:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars32.bat"
if errorlevel 1 exit /b 1
set "SDK=D:\Windows Kits\10"
set "SDKVER=10.0.22621.0"
set "INCLUDE=%INCLUDE%;%SDK%\Include\%SDKVER%\ucrt;%SDK%\Include\%SDKVER%\um;%SDK%\Include\%SDKVER%\shared"
set "LIB=%LIB%;%SDK%\Lib\%SDKVER%\ucrt\x86;%SDK%\Lib\%SDKVER%\um\x86"
pushd "%~dp0"
if not exist build mkdir build
if not exist dist mkdir dist
cl /nologo /LD /O2 /MT /EHsc /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS /DWIN32_LEAN_AND_MEAN /Fo"build\\" "netfix\netfix.cpp" /Fe"dist\netfix.dll" ws2_32.lib kernel32.lib /link /IMPLIB:"build\netfix.lib"
if errorlevel 1 exit /b 1
echo NETFIX BUILT
dir dist\netfix.dll
popd