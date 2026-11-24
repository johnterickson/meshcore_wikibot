param(
    [int]$TimeoutSeconds = 1200,
    [int]$LoadTimeoutSeconds = 600,
    [int]$ContextLength = 32768,
    [int]$NumPredict = 2048,
    [double]$Temperature = 0.2,
    [string]$OutputDirectory = "",
    [string[]]$Models = @(),
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location (Join-Path $root "home-assistant-gateway")
try {
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "Gateway TypeScript build failed" }
} finally {
    Pop-Location
}
Push-Location $root
try {
    $arguments = @(
        "--env-file=.env",
        "home-assistant-gateway\dist\modelMatrix.js",
        "--timeout-seconds", $TimeoutSeconds.ToString(),
        "--load-timeout-seconds", $LoadTimeoutSeconds.ToString(),
        "--context-length", $ContextLength.ToString(),
        "--num-predict", $NumPredict.ToString(),
        "--temperature", $Temperature.ToString([Globalization.CultureInfo]::InvariantCulture)
    )
    if ($OutputDirectory) { $arguments += @("--output-directory", $OutputDirectory) }
    if ($Models.Count) { $arguments += @("--models", ($Models -join ",")) }
    if ($DryRun) { $arguments += "--dry-run" }
    & node @arguments
    if ($LASTEXITCODE -ne 0) { throw "Model matrix failed; inspect the saved status and runner log" }
} finally {
    Pop-Location
}
