@echo off
setlocal
cd /d "%~dp0"
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
for /f "usebackq delims=" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS (echo Visual Studio C++ tools not found. & exit /b 1)
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
if not exist build\win mkdir build\win
if not exist dist mkdir dist

pushd src
rc /nologo /fo ..\build\win\app.res app.rc || (popd & exit /b 1)
popd

cl /nologo /std:c++17 /O2 /GL /Gw /MT /EHsc /utf-8 /W3 /external:W0 /external:I vendor /Fobuild\win\ ^
  src\main.cpp build\win\app.res /Fe:dist\Onde.exe ^
  /link /LTCG /SUBSYSTEM:WINDOWS /MANIFEST:NO /OPT:REF /OPT:ICF ^
  ole32.lib oleaut32.lib shell32.lib shlwapi.lib dwmapi.lib uuid.lib gdi32.lib user32.lib advapi32.lib || exit /b 1
copy /y vendor\WebView2Loader.dll dist\ >nul
echo Built dist\Onde.exe
