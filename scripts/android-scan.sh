#!/usr/bin/env bash
# Scans an apk with MobSF, the Mobile Security Framework, and fails when it finds a serious problem.
set -euo pipefail
key=$(openssl rand -hex 16) at=http://localhost:8000/api/v1
docker run -d --name mobsf -p 8000:8000 -e MOBSF_API_KEY="$key" opensecurity/mobile-security-framework-mobsf:latest > /dev/null
for _ in $(seq 60); do curl -sf -o /dev/null http://localhost:8000/login/ && break; sleep 3; done
api() { curl -sSf -H "Authorization: $key" "$@"; }
mkdir -p scan
hash=$(api -F "file=@$1;type=application/octet-stream" $at/upload | jq -r .hash)
api -d "hash=$hash" $at/scan > scan/report.json
api -d "hash=$hash" $at/scorecard > scan/scorecard.json
api -d "hash=$hash" $at/download_pdf > scan/report.pdf || true
jq -r '"Security score: \(.security_score)/100",
  "Trackers: \(.trackers)",
  "Serious: \(.high|length)", (.high[]? | "  - \(.title)"),
  "Warnings: \(.warning|length)", (.warning[]? | "  - \(.title)")' scan/scorecard.json | tee -a "$GITHUB_STEP_SUMMARY"
while IFS= read -r t; do echo "::warning title=MobSF::$t"; done < <(jq -r '"score \(.security_score), \(.high|length) serious: \([.high[]?.title]|join("; ")); \(.warning|length) warnings: \([.warning[]?.title]|join("; "))"' scan/scorecard.json)
test "$(jq '.high|length' scan/scorecard.json)" = 0
