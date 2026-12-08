//! Candidate bridge execution. Receipt membership requires a separately authenticated
//! Robinhood receipts root. No RPC-supplied root is admitted by ARQ consensus.
pub mod deposit;
pub mod rollup;
