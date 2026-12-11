@echo off
rem ===========================================================================
rem  build-apk.bat : build the MobileLLM Alpha APK in Docker and keep a copy
rem  outside the repo.
rem
rem    scripts\build-apk.bat [release^|debug] [--install] [--no-mirror] [--out DIR]
rem
rem    release       APK with the JS bundled in (default)
rem    debug         dev-client APK (loads JS from Metro)
rem    --install     install on the USB-connected phone afterwards (adb -r keeps data)
rem    --no-mirror   download Gradle from services.gradle.org instead of the mirror
rem    --out DIR     where to keep APKs (default: MOBILELLM_BUILDS, or
rem                  MobileLLM-Builds next to the repo's folder)
rem
rem  Steps: start Docker if needed, check free disk space (Docker's disk image
rem  can't grow on a full drive and the build then hangs with no error), build,
rem  copy the APK as MobileLLM-Alpha-<variant>-v<version>-<date>-<commit>.apk plus
rem  a -latest copy and a .sha256 file, then report Docker's disk use.
rem  The full build log is kept next to the APKs.
rem ===========================================================================
setlocal EnableExtensions EnableDelayedExpansion
rem Before any shift: shift moves %0 too, and %~dp0 would then point elsewhere.
set "SCRIPT_DIR=%~dp0"

rem ---- settings --------------------------------------------------------------
set "MIN_FREE_GB=10"
set "GRADLE_MIRROR=https://mirrors.cloud.tencent.com/gradle"
set "DOCKER_EXE=C:\Program Files\Docker\Docker\Docker Desktop.exe"

rem ---- arguments ---------------------------------------------------------------
set "VARIANT=release"
set "INSTALL=0"
set "USE_MIRROR=1"
set "OUT_DIR=%MOBILELLM_BUILDS%"
:args
if "%~1"=="" goto args_done
if /i "%~1"=="release"     ( set "VARIANT=release" & shift & goto args )
if /i "%~1"=="debug"       ( set "VARIANT=debug"   & shift & goto args )
if /i "%~1"=="--install"   ( set "INSTALL=1"       & shift & goto args )
if /i "%~1"=="--no-mirror" ( set "USE_MIRROR=0"    & shift & goto args )
if /i "%~1"=="--out" (
  if "%~2"=="" ( echo [build] --out needs a folder & exit /b 2 )
  set "OUT_DIR=%~2" & shift & shift & goto args
)
if /i "%~1"=="--help" goto usage
if /i "%~1"=="-h"     goto usage
echo [build] Unknown option: %~1
goto usage
:args_done

rem The project is the folder above this script; default output is outside the repo.
pushd "%SCRIPT_DIR%.." || exit /b 1
set "PROJECT=%CD%"
if "%OUT_DIR%"=="" set "OUT_DIR=%PROJECT%\..\..\MobileLLM-Builds"
if not exist "%OUT_DIR%" mkdir "%OUT_DIR%" || ( echo [build] Can't create %OUT_DIR% & goto fail )
for %%I in ("%OUT_DIR%") do set "OUT_DIR=%%~fI"

for /f "usebackq delims=" %%T in (`powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmm"`) do set "STAMP=%%T"
set "LOG=%OUT_DIR%\build-%VARIANT%-%STAMP%.log"

echo.
echo [build] MobileLLM Alpha, %VARIANT% APK
echo [build] project: %PROJECT%
echo [build] output:  %OUT_DIR%
echo.

rem ---- 1. Docker running? ----------------------------------------------------
where docker >nul 2>&1 || ( echo [build] The docker command isn't installed or not on PATH. & goto fail )
docker info >nul 2>&1
if not errorlevel 1 goto docker_up
if not exist "%DOCKER_EXE%" ( echo [build] Docker isn't running and Docker Desktop wasn't found. & goto fail )
echo [build] Starting Docker Desktop...
start "" "%DOCKER_EXE%"
set /a WAITED=0
:wait_docker
timeout /t 5 /nobreak >nul
set /a WAITED+=5
docker info >nul 2>&1
if not errorlevel 1 goto docker_up
if %WAITED% lss 180 goto wait_docker
echo [build] Docker didn't start within 3 minutes.
echo [build] If it hangs on its loading screen, check that the drive holding its disk image has free space.
goto fail
:docker_up
echo [build] Docker is running.

rem ---- 2. Free disk space ----------------------------------------------------
rem Docker's disk image lives where Docker Desktop's settings say (default: C:).
set "DOCKER_DRIVE=%SystemDrive%"
for /f "usebackq delims=" %%D in (`powershell -NoProfile -Command "$f = Join-Path $env:APPDATA 'Docker\settings-store.json'; if (Test-Path $f) { $s = Get-Content $f -Raw | ConvertFrom-Json; if ($s.CustomWslDistroDir) { Split-Path -Qualifier $s.CustomWslDistroDir } }"`) do set "DOCKER_DRIVE=%%D"
for %%I in ("%OUT_DIR%") do set "OUT_DRIVE=%%~dI"
call :check_free "%DOCKER_DRIVE%" "Docker's disk image" || goto fail
if /i not "%OUT_DRIVE%"=="%DOCKER_DRIVE%" ( call :check_free "%OUT_DRIVE%" "the output folder" || goto fail )

rem ---- 3. Build ----------------------------------------------------------------
set "APK_NAME=MobileLLM-Alpha-%VARIANT%.apk"
if exist "dist\%APK_NAME%" del /q "dist\%APK_NAME%"
set "MIRROR_ARG="
if "%USE_MIRROR%"=="1" set "MIRROR_ARG=--build-arg GRADLE_DIST_BASE=%GRADLE_MIRROR%"

echo [build] Building (log: %LOG%). This takes about 5 minutes with a warm cache.
echo.
rem docker writes its progress to stderr; Tee-Object shows it and saves the log.
docker build --progress=plain --target apk --build-arg VARIANT=%VARIANT% %MIRROR_ARG% --output type=local,dest=./dist . 2>&1 | powershell -NoProfile -Command "$input | Tee-Object -FilePath '%LOG%'"

rem Success is the APK being there: the exit code is lost in the pipe above.
if not exist "dist\%APK_NAME%" (
  echo.
  echo [build] FAILED: no APK was produced. See the end of %LOG%
  goto fail
)

rem ---- 4. Keep a copy outside the repo -------------------------------------
for /f "usebackq delims=" %%V in (`node -p "require('./app.json').expo.version"`) do set "APP_VERSION=%%V"
set "COMMIT=nogit"
for /f "usebackq delims=" %%C in (`git rev-parse --short HEAD 2^>nul`) do set "COMMIT=%%C"
git diff --quiet HEAD -- . 2>nul || set "COMMIT=!COMMIT!-dirty"

set "OUT_APK=%OUT_DIR%\MobileLLM-Alpha-%VARIANT%-v%APP_VERSION%-%STAMP%-%COMMIT%.apk"
copy /y "dist\%APK_NAME%" "%OUT_APK%" >nul || ( echo [build] Couldn't copy the APK to %OUT_DIR% & goto fail )
copy /y "dist\%APK_NAME%" "%OUT_DIR%\MobileLLM-Alpha-%VARIANT%-latest.apk" >nul
for /f "usebackq delims=" %%H in (`powershell -NoProfile -Command "(Get-FileHash -Algorithm SHA256 '%OUT_APK%').Hash.ToLower()"`) do set "SHA=%%H"
for %%F in ("%OUT_APK%") do set "OUT_APK_FILE=%%~nxF"
> "%OUT_APK%.sha256" echo !SHA!  !OUT_APK_FILE!

echo.
echo [build] APK:    %OUT_APK%
echo [build] latest: %OUT_DIR%\MobileLLM-Alpha-%VARIANT%-latest.apk
echo [build] sha256: !SHA!

rem ---- 5. Install (optional) -----------------------------------------------
if "%INSTALL%"=="1" call :install

rem ---- 6. Disk report ------------------------------------------------------
echo.
echo [build] Docker disk use:
docker system df
call :report_free "%DOCKER_DRIVE%"
echo.
echo [build] Done.
popd
exit /b 0

rem ===========================================================================
:check_free
rem %1 drive (e.g. D:), %2 what lives there
set "FREE_GB="
for /f "usebackq delims=" %%G in (`powershell -NoProfile -Command "[math]::Floor((Get-PSDrive -Name ('%~d1'.TrimEnd(':'))).Free / 1GB)"`) do set "FREE_GB=%%G"
if "%FREE_GB%"=="" ( echo [build] Couldn't read free space on %~1; continuing. & exit /b 0 )
echo [build] %~1 has %FREE_GB% GB free ^(%~2^).
if %FREE_GB% lss %MIN_FREE_GB% (
  echo [build] Not enough space: a build needs at least %MIN_FREE_GB% GB free on %~1.
  echo [build] Free some space, or reclaim Docker's: see README.md, "Docker disk use".
  exit /b 1
)
exit /b 0

:report_free
for /f "usebackq delims=" %%G in (`powershell -NoProfile -Command "[math]::Round((Get-PSDrive -Name ('%~d1'.TrimEnd(':'))).Free / 1GB, 1)"`) do echo [build] %~1 now has %%G GB free.
exit /b 0

:install
set "ADB_EXE=%ADB%"
if "%ADB_EXE%"=="" for /f "delims=" %%A in ('where adb 2^>nul') do if "!ADB_EXE!"=="" set "ADB_EXE=%%A"
if "%ADB_EXE%"=="" if defined ANDROID_HOME if exist "%ANDROID_HOME%\platform-tools\adb.exe" set "ADB_EXE=%ANDROID_HOME%\platform-tools\adb.exe"
if "%ADB_EXE%"=="" if exist "D:\Android\platform-tools\adb.exe" set "ADB_EXE=D:\Android\platform-tools\adb.exe"
if "%ADB_EXE%"=="" ( echo [build] --install: adb not found ^(set ADB to its path^). Skipped. & exit /b 0 )
"%ADB_EXE%" get-state >nul 2>&1 || ( echo [build] --install: no phone connected over adb. Skipped. & exit /b 0 )
echo [build] Installing on the phone (keeps app data)...
"%ADB_EXE%" install -r "%OUT_APK%"
exit /b 0

:usage
echo Usage: scripts\build-apk.bat [release^|debug] [--install] [--no-mirror] [--out DIR]
popd 2>nul
exit /b 2

:fail
echo.
echo [build] Stopped.
popd 2>nul
exit /b 1
