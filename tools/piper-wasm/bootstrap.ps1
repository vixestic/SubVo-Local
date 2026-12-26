# SPDX-License-Identifier: GPL-3.0-only
# Windows x64, Python 3.12+ and Node.js are required.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
function Invoke-CheckedProgram {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Command failed: $Program" }
}
Invoke-CheckedProgram 'python' @("$root/fetch.py")
Invoke-CheckedProgram 'python' @('-m', 'venv', "$root/work/tools")
$python = "$root/work/tools/Scripts/python.exe"
Invoke-CheckedProgram $python @('-m', 'pip', 'install', '--disable-pip-version-check',
    'cmake==3.27.9', 'ninja==1.11.1.1', 'ziglang==0.13.0')
Invoke-CheckedProgram 'python' @("$root/work/emsdk/emsdk.py", 'install', '3.1.47')
Invoke-CheckedProgram 'python' @("$root/work/emsdk/emsdk.py", 'activate', '3.1.47')
Invoke-CheckedProgram 'python' @("$root/build.py")
