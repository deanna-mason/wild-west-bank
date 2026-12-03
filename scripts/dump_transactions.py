#!/usr/bin/env python3
"""Scan the full TransactionLogs DynamoDB table and write all items to CSV.

Usage:
    python3 scripts/dump_transactions.py

Requires boto3 and AWS credentials with dynamodb:Scan permission on
TransactionLogs (region from AWS_REGION, default us-west-2).
"""

import csv
import os
from decimal import Decimal
from pathlib import Path

import boto3

TABLE_NAME = "TransactionLogs"
REGION = os.environ.get("AWS_REGION", "us-west-2")
OUTPUT_CSV = Path(__file__).resolve().parents[1] / "transactions_export.csv"

# Column order matches the existing report CSV for consistency.
COLUMNS = [
    "MerchantName",
    "ReceivedAt",
    "AccountNumber",
    "Amount",
    "CardHolderName",
    "CardType",
    "Status",
    "TransactionType",
    "CCHTimestamp",
]


def scan_all_items(table):
    items = []
    kwargs = {}
    while True:
        response = table.scan(**kwargs)
        items.extend(response.get("Items", []))
        last_key = response.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key
    return items


def normalize(value):
    if isinstance(value, Decimal):
        # Drop trailing zeros but keep precision.
        return format(value.normalize(), "f") if value % 1 else str(int(value))
    if value is None:
        return ""
    return value


def main():
    dynamodb = boto3.resource("dynamodb", region_name=REGION)
    table = dynamodb.Table(TABLE_NAME)

    print(f"Scanning {TABLE_NAME} in {REGION}...")
    items = scan_all_items(table)
    print(f"Retrieved {len(items)} items.")

    # Collect any extra columns we didn't know about so nothing is dropped.
    extra_cols = sorted({k for item in items for k in item.keys()} - set(COLUMNS))
    all_cols = COLUMNS + extra_cols

    with OUTPUT_CSV.open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=all_cols)
        writer.writeheader()
        for item in items:
            writer.writerow({col: normalize(item.get(col, "")) for col in all_cols})

    print(f"Wrote {OUTPUT_CSV}")


if __name__ == "__main__":
    main()
