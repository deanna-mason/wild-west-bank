#!/usr/bin/env bash
# reset_accounts.sh — Reset checking balances + credit-used for all 50 accounts.
# Requires: aws CLI v2 with credentials for the account that owns the table
# (set AWS_PROFILE, or rely on your default credentials).

set -euo pipefail

REGION="${AWS_REGION:-us-west-2}"
TABLE="BankAccounts"
CSV="$(dirname "$0")/../BankAccounts.csv"

if [ ! -f "$CSV" ]; then
  echo "Cannot find $CSV" >&2
  exit 1
fi

echo "Using profile: ${AWS_PROFILE:-default}, region: $REGION"
echo "Resetting 50 accounts..."
echo

# Skip CSV header. Fields: AccountHolderName, AccountNumber, AccountStatus,
# CheckingAccountBalance, CreditLimit, CreditUsed, StartingBalance
tail -n +2 "$CSV" | while IFS=',' read -r name number status checking limit used starting; do
  # Strip surrounding quotes.
  name=${name//\"/}
  number=${number//\"/}
  limit=${limit//\"/}

  new_checking=$(( (RANDOM % 24501) + 500 ))       # 500..25000
  limit_int=${limit%.*}
  if [ "${limit_int:-0}" -gt 0 ]; then
    max_used=$(( limit_int / 10 ))
    new_used=$(( RANDOM % (max_used + 1) ))
  else
    new_used=0
  fi

  aws dynamodb update-item \
    --region "$REGION" \
    --table-name "$TABLE" \
    --key "{\"AccountHolderName\":{\"S\":\"$name\"},\"AccountNumber\":{\"S\":\"$number\"}}" \
    --update-expression "SET CheckingAccountBalance = :c, CreditUsed = :u" \
    --expression-attribute-values "{\":c\":{\"N\":\"$new_checking\"},\":u\":{\"N\":\"$new_used\"}}" \
    >/dev/null

  printf "  %-25s %-12s checking=\$%d credit_used=\$%d (limit=\$%s)\n" \
    "$name" "$number" "$new_checking" "$new_used" "$limit_int"
done

echo
echo "Done. Sample verification:"
aws dynamodb scan \
  --region "$REGION" \
  --table-name "$TABLE" \
  --max-items 5 \
  --projection-expression "AccountHolderName, CheckingAccountBalance, CreditUsed, CreditLimit" \
  --output table
