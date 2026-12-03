#!/usr/bin/env bash
# smoke_test.sh — Hits a deployed Lambda URL with 5 canonical inputs and
# asserts the returned message matches expectations.
#
# Usage: LAMBDA_URL=... CCH_NAME=... CCH_TOKEN=... scripts/smoke_test.sh

set -uo pipefail

URL="${LAMBDA_URL:?Set LAMBDA_URL to your function URL}"

GOOD_CCH_NAME="${CCH_NAME:?Set CCH_NAME to a clearinghouse in your CCH table}"
GOOD_CCH_TOKEN="${CCH_TOKEN:?Set CCH_TOKEN}"
# First row of BankAccounts.csv (fake seed data).
GOOD_HOLDER="Pecos Bill"
GOOD_NUMBER="1234567890"

pass=0
fail=0

run_case() {
  local label="$1"
  local body="$2"
  local expected="$3"

  local actual
  actual=$(curl -s -X POST "$URL" \
    -H "Content-Type: application/json" \
    -d "$body" | python3 -c 'import json,sys;d=json.load(sys.stdin); print(d.get("message",""))')

  if [ "$actual" = "$expected" ]; then
    printf "  PASS  %-45s  -> %s\n" "$label" "$actual"
    pass=$((pass + 1))
  else
    printf "  FAIL  %-45s\n        expected: %s\n        got:      %s\n" "$label" "$expected" "$actual"
    fail=$((fail + 1))
  fi
}

echo "Smoke-testing: $URL"
echo

run_case "approved small debit withdrawal" \
  "{\"cch_name\":\"$GOOD_CCH_NAME\",\"cch_token\":\"$GOOD_CCH_TOKEN\",\"account_holder_name\":\"$GOOD_HOLDER\",\"account_number\":\"$GOOD_NUMBER\",\"transaction_type\":\"withdrawal\",\"card_type\":\"debit\",\"amount\":\"1\"}" \
  "Approved."

run_case "huge debit withdrawal -> insufficient funds" \
  "{\"cch_name\":\"$GOOD_CCH_NAME\",\"cch_token\":\"$GOOD_CCH_TOKEN\",\"account_holder_name\":\"$GOOD_HOLDER\",\"account_number\":\"$GOOD_NUMBER\",\"transaction_type\":\"withdrawal\",\"card_type\":\"debit\",\"amount\":\"999999\"}" \
  "Declined - Insufficient Funds."

run_case "bad cch token -> clearinghouse not authorized" \
  "{\"cch_name\":\"$GOOD_CCH_NAME\",\"cch_token\":\"wrong_token\",\"account_holder_name\":\"$GOOD_HOLDER\",\"account_number\":\"$GOOD_NUMBER\",\"transaction_type\":\"withdrawal\",\"card_type\":\"debit\",\"amount\":\"1\"}" \
  "Error - Clearinghouse not authorized."

run_case "missing account_holder_name -> invalid bank info" \
  "{\"cch_name\":\"$GOOD_CCH_NAME\",\"cch_token\":\"$GOOD_CCH_TOKEN\",\"account_number\":\"$GOOD_NUMBER\",\"transaction_type\":\"withdrawal\",\"card_type\":\"debit\",\"amount\":\"1\"}" \
  "Declined - Invalid Bank or Card Information."

run_case "unknown account -> invalid bank info" \
  "{\"cch_name\":\"$GOOD_CCH_NAME\",\"cch_token\":\"$GOOD_CCH_TOKEN\",\"account_holder_name\":\"Nobody Real\",\"account_number\":\"0000000000\",\"transaction_type\":\"withdrawal\",\"card_type\":\"debit\",\"amount\":\"1\"}" \
  "Declined - Invalid Bank or Card Information."

echo
echo "Results: $pass passed, $fail failed."
exit "$fail"
