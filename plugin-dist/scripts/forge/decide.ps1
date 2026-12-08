param([Parameter(ValueFromRemainingArguments = $true)][string[]]$RestArgs = @())

# Launcher only (decision 0: PowerShell files are launchers). Logic lives in decide.mjs.
$ErrorActionPreference = "Stop"
$nodeScript = Join-Path $PSScriptRoot "decide.mjs"
if (-not (Test-Path -LiteralPath $nodeScript)) {
    Write-Error "forge decide Node CLI is missing: $nodeScript"
    exit 2
}

& node $nodeScript @RestArgs
exit $LASTEXITCODE
