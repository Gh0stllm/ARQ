"""Staging-only single-turn regular formatter for wallet recipient questions."""
import re
import chat
from knowledge import normalize


def recipient_question(turns):
    if len(turns)!=1:
        return False
    q=normalize(turns[0])
    if re.search(r'\b(seed|password|recovery|private key|mnemonic|backup|passphrase|inference|qwen|block height|gas|fees?)\b',q):
        return False
    if re.search(r'\b(watch (only|entry|alias|address|account)|smart (account|wallet)|contract wallet|owner eoa)\b',q):
        return True
    return bool(re.search(r'\b(arq|evm|rabby|ethereum)\b',q)
                and re.search(r'\b(bytes?|truncate|truncating|cropped|shorten|shortened|strip|stripping|chop|cut|dropping)\b',q)
                and re.search(r'\b(account|id|address|addresses|recipients?|destinations?|send|payments?|receiver|preview|signing)\b',q))


def compact_question(turns):
    if recipient_question(turns):
        return True
    if len(turns)!=1:
        return False
    q=normalize(turns[0])
    return bool(re.search(r'\b(my|current|read|show|check)\b',q)
                and re.search(r'\b(wallet|tokens?|arq|w?ghost|account)\b',q)
                and re.search(r'\bbalances?\b',q)
                and not re.search(r'\b(seed|password|recovery|private key|mnemonic|backup|passphrase|inference|qwen|block height|gas|fees?|execution|bridge|payment|transaction)\b',q))


def format_regular(turns,block=None):
    # Use the same single-turn framing as public inference. No publication, extra
    # text, examples, answer selection or changes to the generation settings.
    chat.prepare(turns)
    if compact_question(turns):
        return ('<|im_start|>user\n'+turns[0]+'<|im_end|>\n'
                '<|im_start|>assistant\n<think>\n\n</think>\n\n')
    return chat.format_chat(turns,block)
