"""Train rank-16 LoRA on the Mac GPU from the archived, dequantized image."""
import argparse
import json
import math
import random
import time
from pathlib import Path

import mlx.core as mx
import mlx.nn as nn
import mlx.optimizers as optim
from mlx.utils import tree_flatten
from mlx_lm.models.qwen3 import Qwen3Model, ModelArgs
from corpus import tokenizer, prompt, pairs
from image import tensors, sha

FIRST = 16
SCALE = 2.
SEED = 743
RANK = 16


class Adapter(nn.Module):
    def __init__(self, base):
        super().__init__()
        self.base = base
        out, width = base.weight.shape
        self.a = mx.random.normal((width, RANK)) / math.sqrt(width)
        self.b = mx.zeros((RANK, out))

    def __call__(self, x):
        return self.base(x) + (x @ self.a.astype(x.dtype) @ self.b.astype(x.dtype)) * SCALE


def model_from(path, lib):
    args = ModelArgs(model_type='qwen3', hidden_size=2048, num_hidden_layers=28,
                     intermediate_size=6144, num_attention_heads=16, num_key_value_heads=8,
                     rms_norm_eps=1e-6, vocab_size=151936, max_position_embeddings=40960,
                     head_dim=128, tie_word_embeddings=True, rope_theta=1000000.)
    model = Qwen3Model(args)
    weights = []
    for name, w, _, _ in tensors(path, lib):
        a = mx.array(w).astype(mx.bfloat16)
        mx.eval(a)
        weights.append((name+'.weight', a))
    model.load_weights(weights, strict=True)
    model.freeze()
    for layer in model.layers[FIRST:]:
        for module, proj in [(layer.self_attn, 'q_proj'), (layer.self_attn, 'v_proj'),
                             (layer.self_attn, 'o_proj'), (layer.mlp, 'down_proj')]:
            setattr(module, proj, Adapter(getattr(module, proj)))
    return model


def prepare(model, tok, samples_in=None):
    samples = []
    for _, q, answer in (pairs() if samples_in is None else samples_in):
        p = prompt(tok, q)
        a = tok.encode(answer, add_special_tokens=False).ids + [151645]
        if len(a) > 120:
            raise ValueError(q)
        samples.append((p + a, len(p)))
    width = max(len(s) for s, _ in samples)
    x = mx.array([s + [0]*(width-len(s)) for s, _ in samples])
    # Only assistant labels, including the end marker, contribute to loss.
    mask = mx.array([[int(start <= j < len(s)) for j in range(1, width)] for s, start in samples])
    features = []
    for i in range(0, len(samples), 12):
        h = model.embed_tokens(x[i:i+12, :-1])
        for layer in model.layers[:FIRST]:
            h = layer(h, mask='causal')
        mx.eval(h)
        features.append(h)
    return mx.concatenate(features), x[:, 1:], mask


def loss(model, x, y, mask):
    for layer in model.layers[FIRST:]:
        x = layer(x, mask='causal')
    logits = model.embed_tokens.as_linear(model.norm(x))
    ce = nn.losses.cross_entropy(logits.astype(mx.float32), y)
    return (ce * mask).sum() / mask.sum()


def train(args, *, samples=None, rate=0.00045):
    started = time.monotonic()
    mx.random.seed(SEED)
    rng = random.Random(SEED)
    tok = tokenizer(args.tokenizer)
    model = model_from(args.base, args.lib)
    params = dict(tree_flatten(model.trainable_parameters()))
    if len(params) != (28-FIRST)*8 or any(not k.endswith(('.a', '.b')) for k in params):
        raise ValueError(list(params)[:10])
    print('trainable', sum(x.size for x in params.values()), flush=True)
    x, y, mask = prepare(model, tok, samples)
    mx.eval(x, y, mask)
    print('prepared', x.shape, 'labels', mask.sum().item(), flush=True)
    args.output.mkdir(parents=True, exist_ok=False)
    opt = optim.AdamW(learning_rate=rate, weight_decay=0.01)
    grad = nn.value_and_grad(model, loss)
    step = 0
    for epoch in range(1, args.epochs+1):
        order = list(range(len(x)))
        rng.shuffle(order)
        total = count = 0
        for i in range(0, len(x), 8):
            batch = mx.array(order[i:i+8])
            step += 1
            opt.learning_rate = rate * min(1., step/5) * (1. if epoch < 5 else .5)
            value, grads = grad(model, x[batch], y[batch], mask[batch])
            grads, norm = optim.clip_grad_norm(grads, 1.)
            opt.update(model, grads)
            mx.eval(value, model.trainable_parameters(), opt.state, norm)
            if not math.isfinite(value.item()+norm.item()):
                raise ValueError('divergence')
            n = mask[batch].sum().item()
            total += n * value.item()
            count += n
            if step == 1 or step % 10 == 0:
                print('step', step, 'loss', round(value.item(), 4), 'seconds', round(time.monotonic()-started, 2), flush=True)
        path = args.output / f'epoch-{epoch}.safetensors'
        mx.save_safetensors(str(path), dict(tree_flatten(model.trainable_parameters())),
                            metadata={'scale':str(SCALE)})
        print(json.dumps(dict(epoch=epoch, steps=step, train_loss=total/count, sha256=sha(path),
                              seconds=time.monotonic()-started, peak_bytes=mx.get_peak_memory())), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for arg in ('base', 'lib', 'tokenizer', 'output'):
        parser.add_argument(arg, type=Path)
    parser.add_argument('--epochs', type=int, default=6)
    train(parser.parse_args())
