@echo off
setlocal
if defined JAVA_HOME (set "TARS_JAVA=%JAVA_HOME%\bin\java.exe") else (set "TARS_JAVA=java.exe")
"%TARS_JAVA%" -classpath "%~dp0gradle\wrapper\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain %*
exit /b %ERRORLEVEL%
