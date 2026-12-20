@echo off
rem Project-local Maven launcher: pins JDK 27 and the Maven under .tools
setlocal
if "%JAVA_HOME%"=="" set "JAVA_HOME=C:\Program Files\Java\jdk-27.0.1.0.3"
set "MAVEN_HOME=%~dp0.tools\apache-maven-3.9.16"
call "%MAVEN_HOME%\bin\mvn.cmd" %*
endlocal & exit /b %ERRORLEVEL%
