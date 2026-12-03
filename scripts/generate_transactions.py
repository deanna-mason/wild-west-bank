#!/usr/bin/env python3
"""Load generator: sends randomized transactions to the deployed Lambda.

I used this to fill the TransactionLogs table with enough variety to test the
reporting script. Configuration comes from the environment (see .env.example):

    LAMBDA_URL      the function URL to call (required)
    CCH_LIST        comma-separated name:token:weight entries for the
                    clearinghouses registered in your CCH table, e.g.
                    "sample_cch:replace-me:3,demo_cch:replace-me:1"
"""

import csv
import json
import random
import os
import time
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path

LAMBDA_URL = os.environ.get("LAMBDA_URL", "")
ACCOUNTS_CSV = Path(__file__).resolve().parents[1] / "BankAccounts.csv"

NUM_TRANSACTIONS = 300
DELAY_SECONDS = 0.1
REQUEST_TIMEOUT = 15

# (cch_name, cch_token, weight) — weight controls how often each clearinghouse
# is picked, so the report shows a few dominant "biggest customers".
def load_clearinghouses():
    raw = os.environ.get("CCH_LIST", "")
    out = []
    for entry in filter(None, (e.strip() for e in raw.split(","))):
        name, token, weight = entry.split(":")
        out.append((name, token, int(weight)))
    return out


CLEARINGHOUSES = load_clearinghouses()


def load_accounts():
    with ACCOUNTS_CSV.open(newline="") as f:
        return [
            {
                "name": row["AccountHolderName"],
                "number": row["AccountNumber"],
                "checking": float(row["CheckingAccountBalance"]),
                "credit_limit": float(row["CreditLimit"]),
                "credit_used": float(row["CreditUsed"]),
            }
            for row in csv.DictReader(f)
        ]


def pick_clearinghouse():
    names = [c[0] for c in CLEARINGHOUSES]
    weights = [c[2] for c in CLEARINGHOUSES]
    name = random.choices(names, weights=weights, k=1)[0]
    token = next(c[1] for c in CLEARINGHOUSES if c[0] == name)
    return name, token


def pick_amount():
    r = random.random()
    if r < 0.15:
        return round(random.uniform(500, 2000), 2)
    if r < 0.30:
        return round(random.uniform(5, 50), 2)
    return round(random.uniform(1, 500), 2)


def build_transaction(accounts):
    account = random.choice(accounts)
    cch_name, cch_token = pick_clearinghouse()
    transaction_type = random.choices(["withdrawal", "deposit"], weights=[60, 40])[0]
    card_type = random.choices(["debit", "credit"], weights=[70, 30])[0]

    # Credit only makes sense for accounts with a credit line; fall back to debit.
    if card_type == "credit" and account["credit_limit"] == 0:
        card_type = "debit"

    return {
        "cch_name": cch_name,
        "cch_token": cch_token,
        "account_holder_name": account["name"],
        "account_number": account["number"],
        "transaction_type": transaction_type,
        "card_type": card_type,
        "amount": str(pick_amount()),
    }


def post_transaction(payload):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        LAMBDA_URL,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, body
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", errors="replace")
    except Exception as e:
        return 0, f"ERROR: {e}"


def extract_message(body):
    try:
        outer = json.loads(body)
        inner_body = outer.get("body") if isinstance(outer, dict) else None
        if isinstance(inner_body, str):
            return json.loads(inner_body).get("message", inner_body)
        if isinstance(outer, dict) and "message" in outer:
            return outer["message"]
    except (json.JSONDecodeError, TypeError):
        pass
    return body[:120]


def main():
    if not LAMBDA_URL or not CLEARINGHOUSES:
        raise SystemExit("Set LAMBDA_URL and CCH_LIST first (see .env.example).")
    random.seed()
    accounts = load_accounts()
    print(f"Loaded {len(accounts)} accounts; sending {NUM_TRANSACTIONS} transactions.\n")

    status_counter = Counter()
    cch_counter = Counter()

    for i in range(1, NUM_TRANSACTIONS + 1):
        payload = build_transaction(accounts)
        status, body = post_transaction(payload)
        message = extract_message(body)
        status_counter[status] += 1
        cch_counter[payload["cch_name"]] += 1

        print(
            f"[{i:3d}/{NUM_TRANSACTIONS}] {status} "
            f"{payload['cch_name']:22s} {payload['transaction_type']:10s} "
            f"{payload['card_type']:6s} ${payload['amount']:>8s} "
            f"{payload['account_holder_name']:22s} -> {message}"
        )
        time.sleep(DELAY_SECONDS)

    print("\n--- Summary ---")
    print("HTTP status counts:")
    for status, count in sorted(status_counter.items()):
        print(f"  {status}: {count}")
    print("\nPer-clearinghouse counts:")
    for name, count in cch_counter.most_common():
        print(f"  {name:22s} {count}")


if __name__ == "__main__":
    main()
