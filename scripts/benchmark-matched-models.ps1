param(
    [int]$TimeoutSeconds = 1200,
    [int]$LoadTimeoutSeconds = 600,
    [int]$ContextLength = 32768,
    [int]$NumPredict = 2048,
    [double]$Temperature = 0.2,
    [string]$OutputDirectory = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutputDirectory) {
    $OutputDirectory = Join-Path $root ("test-runs\" + (Get-Date -Format "yyyy-MM-dd-HHmmss") + "-matched-screen")
}
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $OutputDirectory) { throw "Output directory already exists: $OutputDirectory" }
$models = @("nvidia/nemotron-3-nano-4b@q4_k_m", "qwen3.8-4b-distill@q4_k_m")
$strataModel = "inkling-2-mini-ud-q4_k_xl"
$loaded = & lms ps --json
if ($LASTEXITCODE -ne 0) { throw "Unable to inspect LM Studio state" }
if (@($loaded | ConvertFrom-Json).Count) { throw "Matched screen requires no loaded LM Studio models; refusing to unload unrelated models" }
$inventoryJson = & lms ls --llm --json
if ($LASTEXITCODE -ne 0) { throw "Unable to inspect selected LM Studio variants" }
$inventory = @($inventoryJson | ConvertFrom-Json)
foreach ($key in $models) {
    $group = $key.Split("@")[0]
    $entry = $inventory | Where-Object { $_.modelKey -eq $group }
    if ($entry.selectedVariant -and $entry.selectedVariant -ne $key) {
        throw "Select $key in LM Studio before the matched screen; the grouped CLI fallback currently selects $($entry.selectedVariant). No selection or model state was changed."
    }
}
$props = Invoke-RestMethod http://127.0.0.1:8080/props -TimeoutSec 15
if ($props.model_alias -ne $strataModel -or $props.default_generation_settings.n_ctx -ne $ContextLength -or $props.total_slots -ne 1) {
    throw "Strata must already serve the requested Inkling model with context $ContextLength and one slot"
}

$lockPath = Join-Path $root "test-runs\.model-matrix.lock"
$lock = [IO.File]::Open($lockPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
$started = (Get-Date).ToUniversalTime().ToString("o")
$lockBytes = [Text.Encoding]::UTF8.GetBytes((@{ pid = $PID; started = $started; outputDirectory = $OutputDirectory; backend = "matched-screen" } | ConvertTo-Json))
$container = $null
$created = $false
$finished = $false
$environmentNames = @("MATRIX_WIKI_URL", "MATRIX_CONTROL_URL", "MATRIX_GATEWAY_CONTAINER", "MATRIX_GATEWAY_IMAGE", "MATRIX_WORKFLOW", "MATRIX_LOCK_DIRECTORY", "MATRIX_REQUIRE_EMPTY_INITIAL_MODELS")
$previousEnvironment = @{}
foreach ($name in $environmentNames) { $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, "Process") }

function Save-Json($Path, $Value) {
    [IO.File]::WriteAllText($Path, (($Value | ConvertTo-Json -Depth 12) + "`n"), [Text.UTF8Encoding]::new($false))
}
function Save-Screen($State, $Phase) {
    $cells = @()
    foreach ($backend in @("strata", "lmstudio")) {
        $summaryPath = Join-Path $OutputDirectory "$backend\summary.json"
        if (Test-Path -LiteralPath $summaryPath) {
            foreach ($cell in @(Get-Content -LiteralPath $summaryPath -Raw | ConvertFrom-Json)) {
                $directory = if ($cell.directory) { $cell.directory } else { Join-Path $OutputDirectory $backend }
                $sourceFile = Join-Path $directory ($cell.case + ".json")
                $cells += [pscustomobject]@{
                    backend = $backend; model = $cell.model; case = $cell.case
                    execution_status = $cell.execution_status; http_status = $cell.http_status
                    wall_seconds = $cell.wall_seconds; grade = $cell.grade; error = $cell.error
                    answer = $cell.answer; source_file = if (Test-Path -LiteralPath $sourceFile) { $sourceFile } else { $null }
                }
            }
        }
    }
    if ($State -eq "completed") {
        if ($cells.Count -ne 12) { throw "Matched screen ended without all 12 result records" }
        if (@($cells | Where-Object { $_.execution_status -ne "completed" }).Count) { $State = "completed_with_errors" }
    }
    Save-Json (Join-Path $OutputDirectory "summary.json") $cells
    Save-Json (Join-Path $OutputDirectory "status.json") @{
        state = $State; phase = $Phase; started = $started
        updated = (Get-Date).ToUniversalTime().ToString("o")
        recorded_cells = $cells.Count
        completed_cells = @($cells | Where-Object { $_.execution_status -eq "completed" }).Count
        total_cells = 12
    }
}

Push-Location $root
try {
    $lock.Write($lockBytes, 0, $lockBytes.Length)
    $lock.Flush()
    New-Item -ItemType Directory -Path $OutputDirectory | Out-Null
    $created = $true
    Write-Output "MATCHED_OUTPUT_DIRECTORY=$OutputDirectory"
    Save-Json (Join-Path $OutputDirectory "settings.json") @{
        workflow = "single-agent-query-compact-citations-v2"; started = $started
        strata_model = $strataModel; lmstudio_models = $models; strata_props = $props
        temperature = $Temperature; num_predict = $NumPredict; context_length = $ContextLength
        timeout_seconds = $TimeoutSeconds; load_timeout_seconds = $LoadTimeoutSeconds
        initial_lmstudio_models = @(); cases_per_model = 4; planned_cells = 12
        gpu_kv_placement = "Strata inherited; LM Studio maximum GPU offload with RAM spill and inherited KV settings. Backend/profile differences remain recorded, not matched."
        production_configuration_changed = $false; shared_strata_changed = $false
    }
    Save-Screen "running" "strata"
    & (Join-Path $PSScriptRoot "benchmark-strata.ps1") -Model $strataModel -OutputDirectory (Join-Path $OutputDirectory "strata") -TimeoutSeconds $TimeoutSeconds -NumPredict $NumPredict -Temperature $Temperature

    Save-Screen "running" "lmstudio-starting"
    $containerName = "wikibot-matched-" + [Guid]::NewGuid().ToString("N")
    $container = $containerName
    & docker compose run --detach --no-deps --name $containerName `
        --publish "127.0.0.1::8080" --publish "127.0.0.1::8081" `
        --env "INFERENCE_BACKEND=lmstudio" home-assistant-gateway node dist/server.js
    if ($LASTEXITCODE -ne 0) { throw "Unable to start isolated LM Studio gateway" }
    $wikiAddress = & docker port $container 8080/tcp
    if ($LASTEXITCODE -ne 0 -or $wikiAddress -notmatch '^127\.0\.0\.1:\d+$') { throw "Invalid isolated Wikipedia listener" }
    $controlAddress = & docker port $container 8081/tcp
    if ($LASTEXITCODE -ne 0 -or $controlAddress -notmatch '^127\.0\.0\.1:\d+$') { throw "Invalid isolated control listener" }
    $image = & docker inspect --format "{{.Image}}" $container
    if ($LASTEXITCODE -ne 0) { throw "Unable to identify isolated gateway image" }
    $strataSettings = Get-Content -LiteralPath (Join-Path $OutputDirectory "strata\settings.json") -Raw | ConvertFrom-Json
    if ($image -ne $strataSettings.gateway_image) { throw "Gateway image changed between phases; refusing an unmatched native trial" }
    $deadline = (Get-Date).AddSeconds(30)
    $health = $null
    do {
        Start-Sleep -Milliseconds 500
        try {
            $health = Invoke-RestMethod "http://$wikiAddress/health" -TimeoutSec 5
        } catch [System.Net.Http.HttpRequestException], [System.OperationCanceledException], [Microsoft.PowerShell.Commands.HttpResponseException] {
            Write-Warning ("Isolated gateway is not ready: " + $_.Exception.Message)
        }
        if ($health.status -and $health.backend -eq "lmstudio") { break }
    } while ((Get-Date) -lt $deadline)
    if (-not $health.status -or $health.backend -ne "lmstudio") { throw "Isolated gateway failed readiness" }
    [Environment]::SetEnvironmentVariable("MATRIX_WIKI_URL", "http://$wikiAddress", "Process")
    [Environment]::SetEnvironmentVariable("MATRIX_CONTROL_URL", "http://$controlAddress", "Process")
    [Environment]::SetEnvironmentVariable("MATRIX_GATEWAY_CONTAINER", $container, "Process")
    [Environment]::SetEnvironmentVariable("MATRIX_GATEWAY_IMAGE", $image, "Process")
    [Environment]::SetEnvironmentVariable("MATRIX_WORKFLOW", "single-agent-query-compact-citations-v2", "Process")
    [Environment]::SetEnvironmentVariable("MATRIX_LOCK_DIRECTORY", $OutputDirectory, "Process")
    [Environment]::SetEnvironmentVariable("MATRIX_REQUIRE_EMPTY_INITIAL_MODELS", "true", "Process")
    Save-Screen "running" "lmstudio"
    & (Join-Path $PSScriptRoot "benchmark-all-models.ps1") -Models $models -OutputDirectory (Join-Path $OutputDirectory "lmstudio") -TimeoutSeconds $TimeoutSeconds -LoadTimeoutSeconds $LoadTimeoutSeconds -ContextLength $ContextLength -NumPredict $NumPredict -Temperature $Temperature
    $finished = $true
} finally {
    try {
        if ($created) { Save-Screen $(if ($finished) { "completed" } else { "failed" }) "finished" }
    } finally {
        try {
            if ($container) {
                & docker inspect --format "{{.Id}}" $container
                if ($LASTEXITCODE -eq 0) {
                    & docker stop --time 10 $container
                    if ($LASTEXITCODE -ne 0) { throw "Failed to stop owned benchmark container: $container" }
                    & docker rm $container
                    if ($LASTEXITCODE -ne 0) { throw "Failed to remove owned benchmark container: $container" }
                } else {
                    Write-Warning "Owned benchmark container was not created or is already absent: $container"
                }
            }
        } finally {
            foreach ($name in $environmentNames) { [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], "Process") }
            $lock.Dispose()
            Remove-Item -LiteralPath $lockPath
            Pop-Location
        }
    }
}
