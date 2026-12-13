set -eu
node test-rewards.mjs
node dist/trial-pool.mjs &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$pid"
node test-share.mjs
node dist/arq-miner.mjs --pool --test
node test.cjs http://127.0.0.1:7331/
