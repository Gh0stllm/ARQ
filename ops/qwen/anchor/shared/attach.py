"""Best-effort attachment to an already selected payment batch."""
from merkle import LIMIT, TAG

PREFIX = b'ARQ_QWEN_PAY_'
SMALL = b'ARQ_TRANSFER_BATCH_V1'
LARGE = b'ARQ_TRANSFER_BATCH_V2'
EVM = b'ARQ_EVM_BATCH_V1'
EXTRA = len(PREFIX) + 1 + 41


def attach(payments, commitment=None):
    # Never wait for AI. Carry the ready commitment forward if it cannot fit.
    if not isinstance(commitment, bytes) or len(commitment) != 41:
        return payments
    n = int.from_bytes(commitment[5:9], 'little')
    if not commitment.startswith(TAG) or not 1 <= n <= LIMIT or not any(commitment[9:]):
        return payments
    for tag, variant, maximum in [(SMALL,b'1',60000),(LARGE,b'2',36000000),(EVM+b'[{',b'E',36000000)]:
        if payments.startswith(tag) and len(payments)+EXTRA <= maximum:
            return PREFIX + variant + commitment + payments
    return payments
