param(
    [string]$Model = "inkling-2-mini-ud-q4_k_xl",
    [string]$BaseUrl = "http://host.docker.internal:8080/v1",
    [int]$TimeoutSeconds = 1200,
    [int]$NumPredict = 2048,
    [double]$Temperature = 0.2,
    [string]$OutputDirectory = "",
    [string[]]$Cases = @()
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutputDirectory) {
    $OutputDirectory = Join-Path $root ("test-runs\" + (Get-Date -Format "yyyy-MM-dd-HHmmss") + "-strata")
}
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $OutputDirectory) { throw "Output directory already exists: $OutputDirectory" }
$parent = Split-Path -Parent $OutputDirectory
$name = Split-Path -Leaf $OutputDirectory
if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent | Out-Null }

Push-Location (Join-Path $root "home-assistant-gateway")
try {
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "Gateway TypeScript build failed" }
} finally {
    Pop-Location
}
Push-Location $root
try {
    & docker compose build home-assistant-gateway
    if ($LASTEXITCODE -ne 0) { throw "Benchmark gateway image build failed" }
    $composeJson = & docker compose config --format json
    if ($LASTEXITCODE -ne 0) { throw "Unable to identify the benchmark gateway image" }
    $composeConfig = $composeJson | ConvertFrom-Json
    $imageName = $composeConfig.services.'home-assistant-gateway'.image
    if (-not $imageName) { $imageName = $composeConfig.name + "-home-assistant-gateway" }
    $image = & docker image inspect --format "{{.Id}}" $imageName
    if ($LASTEXITCODE -ne 0) { throw "Unable to inspect the built benchmark gateway image" }
    $arguments = @(
        "compose", "run", "--rm", "--no-deps", "-T",
        "--env", "STRATA_BASE_URL=$BaseUrl",
        "--env", "STRATA_API_KEY",
        "--env", "STRATA_BENCHMARK_GATEWAY_IMAGE=$image",
        "--volume", "${parent}:/results",
        "home-assistant-gateway", "node", "dist/strataBenchmark.js",
        "--model", $Model,
        "--output-directory", "/results/$name",
        "--timeout-seconds", $TimeoutSeconds.ToString(),
        "--num-predict", $NumPredict.ToString(),
        "--temperature", $Temperature.ToString([Globalization.CultureInfo]::InvariantCulture)
    )
    if ($Cases.Count) { $arguments += @("--cases", ($Cases -join ",")) }
    & docker @arguments
    if ($LASTEXITCODE -ne 0) { throw "Strata benchmark failed; inspect the saved status and runner log" }
} finally {
    Pop-Location
}
