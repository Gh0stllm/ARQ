"""Offline Qwen3 question answering trial. No RPC, signer or mainnet access."""
import argparse
import hashlib
from pathlib import Path

MODEL_SHA256 = "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897"
CONTEXT = 2048
OUTPUT = 256
INSTRUCTION = (
    "Answer the user's question directly in one or two short sentences. "
    "If the answer depends on missing or private information, say you don't know. "
    "Do not invent details."
)
# Project context is a snapshot of evm/MAINNET.md and ops/ai/README.md.
REFERENCE = (
    "ARQ is a Layer 1 blockchain. Its target block interval is 5 seconds. "
    "On ARQ EVM, the gas currency is wGH0ST. ARQ EVM chain ID is 1095913729. "
    "The ARQ EVM RPC is https://rpc.arq.fyi and explorer is https://explorer.arq.fyi/. "
    "The GPT-2 studio at gpt2.arq.fyi uses a separate staging ledger with four test validators. "
    "Its sponsor pays test ARQ. This local Qwen chat cannot read wallets, use live data, or send transactions."
)


def load_model(path):
    from llama_cpp import Llama
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != MODEL_SHA256:
            raise ValueError("Expected the pinned Qwen3-1.7B Q4_K_M file")
    return Llama(model_path=str(path), n_ctx=CONTEXT, n_threads=4,
                 n_gpu_layers=0, seed=42, verbose=False)


def encode(model, history, question):
    # Only template delimiters may become special tokens.
    def tokens(text, special=False):
        return model.tokenize(text.encode(), add_bos=False, special=special)

    def message(role, content):
        return (tokens(f"<|im_start|>{role}\n", True)
                + tokens(content) + tokens("<|im_end|>\n", True))

    messages = [*history, (question, "")]
    use_notes = any(any(term in q.lower() for term in ("arq", "gh0st", "gpt-2"))
                    for q, _ in messages)
    system = INSTRUCTION
    if use_notes:
        system += "\nFor ARQ questions use these project notes. " + REFERENCE
    head = message("system", system)
    tail = message("user", question) + tokens("<|im_start|>assistant\n<think>\n\n</think>\n\n", True)
    if len(head) + len(tail) + OUTPUT > CONTEXT:
        raise ValueError("Question too long. Try a shorter version.")
    for q, answer in reversed(history):
        turn = message("user", q) + message("assistant", answer)
        if len(head) + len(turn) + len(tail) + OUTPUT > CONTEXT:
            break
        tail = turn + tail
    return head + tail


def ask(model, history, question):
    if not question.strip() or len(question) > 6000:
        raise ValueError("Enter a shorter, non-empty question.")
    prompt = encode(model, history, question)
    result = model(prompt, max_tokens=OUTPUT, temperature=0, repeat_penalty=1,
                   stop=["<|im_end|>", "<|im_start|>"])
    choice = result["choices"][0]
    text = "".join(c for c in choice["text"] if c.isprintable() or c == "\n").strip()
    if choice["finish_reason"] == "length":
        text += "\n[Output limit reached]"
    return text


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("question", nargs="?")
    args = parser.parse_args()
    model = load_model(args.model)
    try:
        if args.question:
            print(ask(model, [], args.question))
            return
        print("ARQ  /  Qwen3 1.7B   ·   Local preview")
        print("Offline answers can be wrong. Keep secrets out of chat.\n"
              "Use /new to start over and /quit to close.")
        history = []
        while True:
            question = input("\nYou › ").strip()
            if question == "/quit":
                break
            if question == "/new":
                history.clear()
                print("New conversation")
                continue
            if not question:
                continue
            try:
                answer = ask(model, history, question)
            except ValueError as error:
                print(error)
                continue
            print("\nQwen ›", answer)
            history = (history + [(question, answer)])[-6:]
    except (EOFError, KeyboardInterrupt):
        print()
    finally:
        model.close()


if __name__ == "__main__":
    main()
