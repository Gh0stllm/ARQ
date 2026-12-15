// Match the active Robinhood escrow exactly. The legacy wrapped_* fields
// remain in RPC responses for history and must never fund a new payment.
export const activeEscrow='832702ba2a6f584dd1fbb8c6659b766fb192a348'
export function isWrappedAsset(id){return id===activeEscrow}
