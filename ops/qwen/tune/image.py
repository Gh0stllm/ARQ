"""Read only the exact ARQ Q4_K_M layout. GGML b13171 provides the block codecs."""
import ctypes as c
import hashlib
import re
from pathlib import Path
import numpy as np

BASE = 'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'
LAYOUT = Path(__file__).resolve().parents[3] / 'crates/state/src/portable/layout.rs'
MAP = dict(attn_k='self_attn.k_proj', attn_q='self_attn.q_proj', attn_v='self_attn.v_proj',
           attn_output='self_attn.o_proj', attn_k_norm='self_attn.k_norm',
           attn_q_norm='self_attn.q_norm', attn_norm='input_layernorm',
           ffn_norm='post_attention_layernorm', ffn_up='mlp.up_proj',
           ffn_down='mlp.down_proj', ffn_gate='mlp.gate_proj')


def sha(path):
    with open(path, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def tensors(path, lib):
    if sha(path) != BASE:
        raise ValueError('expected archived ARQ model')
    gg = c.CDLL(str(lib))
    data = np.memmap(path, mode='r', dtype='uint8')
    for name, kind, offset, cols, rows in re.findall(
            r'\("([^"]+)\.weight",(\d+),(\d+),(\d+),(\d+)\)', LAYOUT.read_text()):
        kind, offset, cols, rows = map(int, (kind, offset, cols, rows))
        if name.startswith('blk.'):
            _, index, layer = name.split('.')
            key = f'layers.{index}.{MAP[layer]}'
        else:
            key = {'token_embd':'embed_tokens', 'output_norm':'norm'}[name]
        if kind == 0:
            w = np.frombuffer(data, dtype='<f4', count=cols, offset=offset)
        else:
            decode = {12:gg.dequantize_row_q4_K, 14:gg.dequantize_row_q6_K}[kind]
            decode.argtypes = [c.c_void_p, c.c_void_p, c.c_int64]
            decode.restype = None
            w = np.empty((rows, cols), dtype=np.float32)
            decode(data.ctypes.data + offset, w.ctypes.data, w.size)
        yield key, w, kind, offset
