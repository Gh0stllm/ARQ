#!/bin/sh
set -eu
F=$1
umask 077
COPYFILE_DISABLE=1 tar -czf "$F/check.tgz" -C ops/qwen/consensus trial.py workers.py -C ../safety portable.py gate.py faults.py -C portable inputs.txt -C "$F" kernel
