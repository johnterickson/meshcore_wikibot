param(
    [string]$OutputDirectory = "",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (!$OutputDirectory) {
    $timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH-mm-ss")
    $OutputDirectory = Join-Path $root "test-runs\$timestamp-quant-temperature"
} elseif (![IO.Path]::IsPathRooted($OutputDirectory)) {
    $OutputDirectory = Join-Path $root $OutputDirectory
}
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)

$phases = @(
    @{
        Name = "nemotron-q6-t02"
        Temperature = 0.2
        Models = @("nvidia/nemotron-3-nano-4b@q6_k")
    },
    @{
        Name = "qwen4-quants-t00"
        Temperature = 0.0
        Models = @(
            "qwen3.8-4b-distill@q4_k_m",
            "qwen3.8-4b-distill@q6_k",
            "qwen3.8-4b-distill@q8_0"
        )
    }
)

if (!$DryRun) {
    if (Test-Path -LiteralPath $OutputDirectory) {
        throw "Output directory already exists: $OutputDirectory. Choose a fresh output directory."
    }
    New-Item -ItemType Directory -Path $OutputDirectory | Out-Null
}

foreach ($phase in $phases) {
    $arguments = @{
        OutputDirectory = Join-Path $OutputDirectory $phase.Name
        Models = $phase.Models
        Temperature = $phase.Temperature
        TimeoutSeconds = 1200
        LoadTimeoutSeconds = 600
        ContextLength = 32768
        NumPredict = 2048
        DryRun = $DryRun
    }
    Write-Output "Starting $($phase.Name): temperature=$($phase.Temperature), models=$($phase.Models -join ',')"
    & (Join-Path $PSScriptRoot "benchmark-all-models.ps1") @arguments
}
