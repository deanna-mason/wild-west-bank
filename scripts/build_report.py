#!/usr/bin/env python3
"""Turn the TransactionLogs CSV dump into report artifacts.

Reads transactions_export.csv, writes build/report_stats.json,
build/report_rows.json, and build/report_cch_pie.png.
"""
import csv
import json
import sys
from collections import Counter
from pathlib import Path

import matplotlib.pyplot as plt

REPO = Path(__file__).resolve().parents[1]
INPUT_CSV = REPO / "transactions_export.csv"
BUILD_DIR = REPO / "build"


def is_success(row):
    return row.get("Status") == "Approved"


def counts_by_merchant(rows):
    return Counter(row.get("MerchantName", "UNKNOWN") for row in rows)


def _ratio_phrase(success, total):
    if total == 0:
        return "No transactions recorded."
    pct = round(100 * success / total)
    return f"About {pct}% success to {100 - pct}% failure."


def summarize(rows):
    amounts = []
    for row in rows:
        try:
            amounts.append(float(row.get("Amount", 0)))
        except (TypeError, ValueError):
            pass
    success = sum(1 for r in rows if is_success(r))
    failure = len(rows) - success
    return {
        "max_amount": max(amounts) if amounts else 0,
        "avg_amount": (sum(amounts) / len(amounts)) if amounts else 0,
        "success_count": success,
        "failure_count": failure,
        "total_count": len(rows),
        "ratio_phrase": _ratio_phrase(success, len(rows)),
    }


def stratified_sample(rows, sample_size=100):
    """Pick rows so the merchant mix mirrors the full dataset.

    Uses largest-remainder allocation: floor(share * sample_size) per merchant,
    then hand the leftover slots to the merchants with the biggest fractional
    remainder. Within each merchant, take the most recent rows.
    """
    by_merchant = {}
    for r in rows:
        by_merchant.setdefault(r.get("MerchantName", "UNKNOWN"), []).append(r)
    total = len(rows)

    floats = {m: len(rs) * sample_size / total for m, rs in by_merchant.items()}
    floors = {m: int(v) for m, v in floats.items()}
    leftover = sample_size - sum(floors.values())
    fractional = sorted(
        ((floats[m] - floors[m], m) for m in floats),
        key=lambda t: t[0],
        reverse=True,
    )
    for _, m in fractional[:leftover]:
        floors[m] += 1

    picked = []
    for m, rs in by_merchant.items():
        n = floors[m]
        if n <= 0:
            continue
        # Spread the picks evenly across this merchant's history so the final
        # date-sorted table interleaves merchants instead of stacking each
        # merchant's tail in one block.
        rs_sorted = sorted(rs, key=lambda r: r.get("ReceivedAt", ""))
        step = len(rs_sorted) / n
        picked.extend(rs_sorted[int(i * step + step / 2)] for i in range(n))

    picked.sort(key=lambda r: r.get("ReceivedAt", ""), reverse=True)
    return picked


def _load_rows(path):
    with path.open(newline="") as f:
        return list(csv.DictReader(f))


def _render_pie(counts, out_path):
    if not counts:
        fig, ax = plt.subplots(figsize=(6, 6))
        ax.text(0.5, 0.5, "No transactions yet", ha="center", va="center", fontsize=18)
        ax.axis("off")
        fig.savefig(out_path, dpi=150, bbox_inches="tight")
        plt.close(fig)
        return

    total = sum(counts.values())
    threshold = 0.01 * total
    big = [(name, n) for name, n in counts.most_common() if n >= threshold]
    small = [(name, n) for name, n in counts.most_common() if n < threshold]
    if small:
        big.append(("Other", sum(n for _, n in small)))

    labels, values = zip(*big)
    fig, ax = plt.subplots(figsize=(7, 7))
    ax.pie(values, labels=labels, autopct="%1.1f%%", startangle=90)
    ax.set_title("Transactions per Clearinghouse", fontsize=14)
    ax.axis("equal")
    fig.savefig(out_path, dpi=150, bbox_inches="tight")
    plt.close(fig)


def main():
    if not INPUT_CSV.exists():
        print(f"Missing {INPUT_CSV}; run dump_transactions.py first.", file=sys.stderr)
        sys.exit(1)

    BUILD_DIR.mkdir(exist_ok=True)
    rows = _load_rows(INPUT_CSV)

    stats = summarize(rows)
    counts = counts_by_merchant(rows)

    # Stratified sample: 100 rows whose merchant mix mirrors the pie chart.
    rows_for_table = stratified_sample(rows, sample_size=100)

    (BUILD_DIR / "report_stats.json").write_text(json.dumps(stats, indent=2))
    (BUILD_DIR / "report_rows.json").write_text(
        json.dumps(rows_for_table, indent=2)
    )
    _render_pie(counts, BUILD_DIR / "report_cch_pie.png")

    print(f"Wrote {len(rows)} rows -> build/")
    print(f"  max=${stats['max_amount']:.2f} avg=${stats['avg_amount']:.2f}")
    print(f"  {stats['ratio_phrase']}")


if __name__ == "__main__":
    main()
