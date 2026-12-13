#!/bin/sh
set -eu
umask 077
dest=$1
cd "$(dirname "$0")"
COPYFILE_DISABLE=1 tar -czf "$dest" trial.py stress.py workers.py endurance.py
