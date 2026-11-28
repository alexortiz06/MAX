@echo off
setlocal
cd /d "%~dp0"

echo.
echo [MAX] Creando una version nueva y publicando automaticamente...
echo.

for /f "delims=" %%V in ('node -p "require('./package.json').version"') do set "VERSION_OLD=%%V"
call npm version patch --no-git-tag-version
for /f "delims=" %%V in ('node -p "require('./package.json').version"') do set "VERSION_NEW=%%V"

git add package.json package-lock.json
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "chore: release v%VERSION_NEW%"
  if errorlevel 1 (
    echo [MAX] No se pudo crear el commit de version.
    exit /b 1
  )
)

git tag "v%VERSION_NEW%"
if errorlevel 1 (
  echo [MAX] La etiqueta v%VERSION_NEW% ya existe.
  exit /b 1
)

git push origin HEAD
if errorlevel 1 exit /b 1

git push origin "v%VERSION_NEW%"
if errorlevel 1 exit /b 1

echo.
echo [MAX] Publicacion enviada.
echo GitHub Actions creara el instalador y el Release v%VERSION_NEW%.
echo Las instalaciones MAX instaladas la descargaran al abrirse o cerrarse.
echo.
pause
