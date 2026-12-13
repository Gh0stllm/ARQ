"""Bounded burst of synthetic requests, then a fully occupied four-replica committee."""
import json
import os
from pathlib import Path
import queue
import sys
import time
from contextlib import ExitStack
from layer import Committee, ROOT

QUESTIONS = (
    "What gas token does ARQ EVM use?",
    "Why does ice float on water?",
    "How many ARQ blocks fit in a minute at the target interval?",
    "Explain what a digital signature proves in plain language.",
    "What is the capital of Australia?",
    "Why does the sky look blue during the day?",
    "What is 17 multiplied by 23?",
    "How does a queue help when many people ask questions at once?",
    "What is the difference between a public and a private key?",
    "What is the boiling point of water at sea level?",
    "What is 9 plus 13?",
    "Why does a solar eclipse happen?",
)


def emit(event, **fields):
    print(json.dumps(dict(event=event, at=time.time(), **fields)), flush=True)


def main():
    limit = int(sys.argv[1])
    if not 1 <= limit <= 48:
        raise ValueError("bounded staging run only")
    tmp = Path(os.environ["RUNTIME_DIRECTORY"])
    out = Path(os.environ["STATE_DIRECTORY"])
    emit("startup")
    with ExitStack() as stack:
        layer = Committee(stack, ROOT.parents[1], tmp, out / "public")
        (out / "session.txt").write_text(layer.session)
        pending = queue.Queue(maxsize=limit)
        rejected = 0
        for i in range(10000):
            try:
                pending.put_nowait(QUESTIONS[i % len(QUESTIONS)])
            except queue.Full:
                rejected += 1
        start = time.monotonic()
        emit("ready", admitted=pending.qsize(), rejected=rejected)
        tokens = 0
        while not pending.empty():
            then = time.monotonic()
            r = layer.execute(pending.get_nowait())
            tokens += r["result"]["tokens"]
            emit("certified", elapsed=round(time.monotonic() - then, 4), **r)
        emit("complete", seconds=round(time.monotonic() - start, 4), count=layer.index, tokens=tokens)


if __name__ == "__main__":
    main()
