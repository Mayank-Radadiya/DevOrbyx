#!/usr/bin/env bash
set -u
cookie_of() {
  bun -e "const s=require('./tests/e2e/.auth/$1.json');process.stdout.write(s.cookies[0].name+'='+s.cookies[0].value)"
}
warm() {
  local path="$1" cookie="$2"
  local out
  out=$(curl -s -o /dev/null -w "%{http_code} %{time_total}s" --max-time 300 -H "Cookie: $cookie" "http://localhost:3000/$path")
  echo "$path -> $out"
}
ONB=$(cookie_of onboarding)
BILL=$(cookie_of billing)
SSO=$(cookie_of sso)
warm "dashboard" "$ONB"
warm "dashboard/new" "$ONB"
warm "dashboard/billing-org" "$BILL"
warm "dashboard/billing-org/settings/billing" "$BILL"
warm "dashboard/billing-org/settings/sso" "$BILL"
warm "dashboard/sso-enterprise/settings/sso" "$SSO"
