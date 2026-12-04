@echo off
set "ARGS="
:argloop
if "%~1"=="" goto :run
set "ARGS=%ARGS% "%~1""
shift
goto :argloop
:run
"%PHANERIS_UV%" run --python 3.13.18 "%PHANERIS_SCRIPTS%\markitdown_cli.py"%ARGS%
