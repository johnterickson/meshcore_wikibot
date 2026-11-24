$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$model = "spark-x2.6-4b"
Set-Location $root

function Save-GatewayLogs([string]$Label, [string]$Start, [string]$End) {
    $logs = & docker compose logs --since $Start --until $End --timestamps --no-color home-assistant-gateway
    if ($LASTEXITCODE -ne 0) { throw "Failed to capture $Label logs" }
    $logs | Set-Content (Join-Path $PSScriptRoot "$Label-gateway.log") -Encoding utf8
}

$models = Invoke-RestMethod -Uri "http://localhost:1234/api/v1/models" -TimeoutSec 15
$selected = @($models.models | Where-Object { $_.key -eq $model })
if ($selected.Count -ne 1 -or $selected[0].loaded_instances.Count -ne 1) {
    throw "Expected exactly one loaded Spark X2.6 instance"
}
$loaded = $selected[0].loaded_instances[0]
if ($loaded.config.context_length -ne 32768 -or $loaded.config.parallel -ne 1) {
    throw "Expected 32768 context and parallel 1"
}
$health = Invoke-RestMethod -Uri "http://localhost:11435/health" -TimeoutSec 15
if (-not $health.status) { throw "Wiki gateway is not healthy" }
$head = & git rev-parse HEAD
$sdkVersion = & docker compose exec -T home-assistant-gateway node -e 'console.log(require("./node_modules/@lmstudio/sdk/package.json").version)'
if ($LASTEXITCODE -ne 0) { throw "Failed to read gateway SDK version" }
[ordered]@{
    start_utc = [DateTime]::UtcNow.ToString("o")
    git_head = $head
    sdk_version = $sdkVersion
    model = $selected[0]
    gpu = @(& nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader)
    lms_ps = (& lms ps | Out-String).Trim()
    temperature = 0.2
    num_predict = 2048
    reasoning_budget = $null
    production_model_changed = $false
    ha_scope = "Synthetic tool emission only; no Home Assistant or device actions executed"
} | ConvertTo-Json -Depth 15 | Set-Content (Join-Path $PSScriptRoot "settings.json") -Encoding utf8

$haScript = @'
import { request } from "node:http";
const body = {
  model: "spark-x2.6-4b",
  messages: [{ role: "user", content: 'Use HassGetState to get the current state of "Desk lamp".' }],
  tools: [{
    type: "function",
    function: {
      name: "HassGetState",
      description: "Get the current state of a Home Assistant entity by name.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "The entity name supplied by the user." } },
        required: ["name"]
      }
    }
  }],
  stream: false,
  options: { temperature: 0.2, num_predict: 2048 }
};
const start = new Date().toISOString();
const started = performance.now();
const result = await new Promise((resolve, reject) => {
  const req = request("http://localhost:8081/api/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.CONTROL_GATEWAY_API_KEY || process.env.GATEWAY_API_KEY}`,
      "Content-Type": "application/json"
    }
  }, res => {
    let text = "";
    res.setEncoding("utf8");
    res.on("data", chunk => text += chunk);
    res.on("error", reject);
    res.on("end", () => resolve({status: res.statusCode, response: JSON.parse(text)}));
  });
  req.on("error", reject);
  req.setTimeout(300000, () => req.destroy(new Error("HA discriminator exceeded five minutes")));
  req.end(JSON.stringify(body));
});
const calls = result.response.message?.tool_calls ?? [];
const call = calls[0]?.function;
console.log(JSON.stringify({
  request: body,
  response: result.response,
  grade: {
    model: body.model,
    http_status: result.status,
    wall_seconds: Number(((performance.now() - started) / 1000).toFixed(3)),
    tool_call_count: calls.length,
    tool_name: call?.name,
    argument_name: call?.arguments?.name,
    content: result.response.message?.content ?? "",
    pass: result.status === 200 && calls.length === 1 &&
      call?.name === "HassGetState" && call?.arguments?.name === "Desk lamp",
    start,
    end: new Date().toISOString()
  }
}, null, 2));
if (result.status !== 200) process.exitCode = 1;
'@

$start = [DateTime]::UtcNow.ToString("o")
Write-Output "Starting HA tool-call discriminator at $start"
$haText = $haScript | & docker compose exec -T home-assistant-gateway node --input-type=module 2> (Join-Path $PSScriptRoot "ha-control-stderr.txt") | Out-String
$haExit = $LASTEXITCODE
$end = [DateTime]::UtcNow.ToString("o")
$haText | Set-Content (Join-Path $PSScriptRoot "ha-control.json") -Encoding utf8
Save-GatewayLogs "ha-control" $start $end
if ($haExit -ne 0) { throw "HA discriminator failed; see saved response and stderr" }
$ha = $haText | ConvertFrom-Json
$ha.grade | ConvertTo-Json -Depth 10 | Set-Content (Join-Path $PSScriptRoot "ha-control-grade.json") -Encoding utf8
$ha.grade | ConvertTo-Json -Compress

$cases = @(
    @{
        label = "mariners"
        question = "/new /query Which active MLB teams have never been to the World Series?"
    },
    @{
        label = "spice-girls"
        question = '/new /query Who are the Spice Girls (stage names in the form "[adjective] Spice" and real names) and what are their birthdays YYYY/MM/DD?'
    }
)
foreach ($case in $cases) {
    $start = [DateTime]::UtcNow.ToString("o")
    Write-Output "Starting $($case.label) at $start"
    $text = & docker compose exec -T home-assistant-gateway node dist/benchmark.js $model --question $case.question --num-predict 2048 --temperature 0.2 2> (Join-Path $PSScriptRoot "$($case.label)-stderr.txt") | Out-String
    $exitCode = $LASTEXITCODE
    $end = [DateTime]::UtcNow.ToString("o")
    $text | Set-Content (Join-Path $PSScriptRoot "$($case.label).json") -Encoding utf8
    [ordered]@{ start = $start; end = $end; question = $case.question; exit_code = $exitCode } |
        ConvertTo-Json | Set-Content (Join-Path $PSScriptRoot "$($case.label)-window.json") -Encoding utf8
    Save-GatewayLogs $case.label $start $end
    if ($exitCode -ne 0) { throw "$($case.label) benchmark failed; see saved response and stderr" }
    $result = $text | ConvertFrom-Json
    Write-Output "$($case.label): HTTP $($result.status), $($result.wall_seconds) seconds"
    Write-Output $result.answer
}
Write-Output "All three benchmarks completed at $([DateTime]::UtcNow.ToString('o'))"
