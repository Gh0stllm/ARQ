"""Compute timing distributions from recorded public receipts and per-seat file times."""
import json
from pathlib import Path
from statistics import mean, median
import sys


def read(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def summary(values):
    return " / ".join(f"{x:.4f}" for x in (mean(values), median(values), max(values)))


def report(folder):
    data = read(folder / "workload.jsonl")
    blocks = read(folder / "mainnet.jsonl")
    by_height = {r["height"]: r for r in read(folder / "timestamps.jsonl")}
    start, end = data[0]["at"], data[-1]["at"]
    if data[-1]["event"] != "complete":
        raise ValueError("unfinished trial")
    for prev, block in zip(blocks, blocks[1:]):
        if prev["height"] + 1 != block["height"] or block["votes"] != 4:
            raise ValueError("unverified or missing block")
    # Count whole commit intervals within the trial window.
    paired = []
    for b in blocks:
        row = by_height[b["height"]]
        if b["archive"] != row["archive"] or abs(row["published"] - b["published"]) > .001:
            raise ValueError("archive changed")
        prior = by_height[b["height"]-1]
        if start <= max(prior["committed"]) <= max(row["committed"]) <= end:
            paired.append((prior, row))
    print(f'Full intervals ending at {paired[0][1]["height"]} through {paired[-1][1]["height"]}')
    print("Metric (s)               mean / median / max")
    for name, func in (("Proposal spacing", lambda row: row["proposed"]),
                       ("Last replica spacing", lambda row: max(row["committed"])),
                       ("Public spacing", lambda row: row["published"])):
        print(f"{name:23}", summary([func(b) - func(a) for a, b in paired]))
    print("Proposal to last replica", summary([max(b["committed"]) - b["proposed"] for _, b in paired]))
    results = [x for x in data if x["event"] == "certified"]
    print("AI job duration        ", summary([x["elapsed"] for x in results]))
    print("AI jobs, clipped, tokens, total seconds", len(results),
          sum(x["result"]["stop"] == "limit" for x in results),
          data[-1]["tokens"], data[-1]["seconds"])


if __name__ == "__main__":
    report(Path(sys.argv[1]))
