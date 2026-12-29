# Run from any directory with Docker Desktop, Java 17 and Maven on PATH.
param([ValidateRange(1, 10)][int] $Rounds = 3)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../backend')
try {
    docker version --format '{{.Server.Version}}'
    if ($LASTEXITCODE -ne 0) { throw 'Docker Engine is unavailable' }

    for ($round = 1; $round -le $Rounds; $round++) {
        Write-Host "Test round $round of $Rounds"
        mvn -B test
        if ($LASTEXITCODE -ne 0) { throw "Maven failed in round $round" }

        $report = 'target/surefire-reports/TEST-com.teampulse.integration.TeamPulseIntegrationTest.xml'
        [xml] $result = Get-Content -LiteralPath $report -Raw -Encoding UTF8
        $suite = $result.testsuite
        if ([int]$suite.tests -lt 6 -or [int]$suite.skipped -ne 0 -or
            [int]$suite.failures -ne 0 -or [int]$suite.errors -ne 0) {
            throw "Docker integration tests incomplete in round $round"
        }
        Write-Host "Round $round passed with $($suite.tests) integration tests and zero skips."
    }
} finally {
    Pop-Location
}
