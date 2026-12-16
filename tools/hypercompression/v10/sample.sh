#!/bin/bash
set -eu
t=../../ops/failover/transition.bin
p=$L/v9/history
"$CARGO_TARGET_DIR/release/helix-ten" "$t" sample "1:$p/early/1" "2:$p/early/2" "3:$p/early/3" "4:$p/early/4" "155:$p/archives/155.commit" "79124:evidence/79124.commit" "79125:evidence/79125.commit" "100000:evidence/100000.commit"
