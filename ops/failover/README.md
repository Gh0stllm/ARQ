# Independent validator failover experiment

Staging only. This directory leaves the mainnet validator and its signing policy unchanged. Do not install these binaries on a production seat or copy any live keys into this test.

Four workers run with separate databases, signing journals, local archives and peer endpoints. Each has only its own signing material and the public roster. No common rounds directory, controller-issued participant list or fifth voter is used. Each worker decides locally when it has three matching votes. A two-seat partition must stop. Recovery replays sequential certificates and executes each payment against the local parent.

The workload is a finite sequence of signed ARQ transfers on a disposable ledger. Each seat has the same ordered transaction hashes, so there is exactly one eligible body per height. This isolates failover from transaction ordering. It does not solve view changes with competing live proposals. The test driver schedules faults and measures progress. It cannot finalize a block.

Keep the build and runtime directories private and outside Git. They contain disposable secrets. Publish source and sanitized measurements only.
