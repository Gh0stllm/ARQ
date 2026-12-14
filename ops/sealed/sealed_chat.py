"""Single-use, memory-only transport for ARQ chat. No queue, receipts or logs."""
import base64
import secrets
import subprocess
import threading
import time

HELPER = '/opt/arq-sealed/sealed_chat'
TTL = 20
LIMIT = 6
_lock = threading.Lock()
_tickets = {}
_capacity = threading.BoundedSemaphore(LIMIT)


def _close(proc):
    try:
        if proc:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            proc.stdin.close()
            proc.stdout.close()
    finally:
        _capacity.release()


def _expire(ticket):
    with _lock:
        item = _tickets.pop(ticket, None)
    if item:
        _close(item[0])


def _issue(model):
    if not _capacity.acquire(blocking=False):
        return 429, {}
    proc = None
    ticket = secrets.token_hex(24)
    try:
        proc = subprocess.Popen([HELPER, model], stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        key = proc.stdout.read(1568)
        if len(key) != 1568:
            raise ValueError
        timer = threading.Timer(TTL, _expire, (ticket,))
        timer.daemon = True
        with _lock:
            _tickets[ticket] = proc, timer, time.monotonic() + TTL
            try:
                timer.start()
            except Exception:
                del _tickets[ticket]
                raise
        return 200, dict(id=ticket, key=base64.b64encode(key).decode())
    except Exception:
        _close(proc)
        return 503, {}


def handle(path, body, model, slot, generate):
    if model not in ('qwen', 'gemma', 'phi') or type(body) is not dict:
        return 400, {}
    if path == '/api/sealed-key' and not body:
        return _issue(model)
    if (path != '/api/sealed' or set(body) != {'id', 'box'}
            or type(body['id']) is not str or len(body['id']) != 48
            or type(body['box']) is not str or len(body['box']) != 7576):
        return 400, {}
    with _lock:
        item = _tickets.pop(body['id'], None)
    if not item:
        return 410, {}
    proc, timer, deadline = item
    timer.cancel()
    try:
        if time.monotonic() >= deadline:
            return 410, {}
        wire = base64.b64decode(body['box'], validate=True)
        if len(wire) != 5682:
            return 400, {}
        proc.stdin.write(wire)
        proc.stdin.flush()
        size = int.from_bytes(proc.stdout.read(2), 'big')
        if not 1 <= size <= 4096:
            return 400, {}
        prompt = proc.stdout.read(size)
        if len(prompt) != size:
            return 400, {}
        if not slot.acquire(blocking=False):
            return 429, {}
        try:
            answer = generate(prompt.decode()).strip().encode()
        finally:
            slot.release()
        if not 1 <= len(answer) <= 8192:
            return 503, {}
        sealed, _ = proc.communicate(len(answer).to_bytes(2, 'big') + answer, timeout=5)
        if proc.returncode or len(sealed) != 8210:
            return 503, {}
        return 200, dict(box=base64.b64encode(sealed).decode())
    except ValueError:
        return 400, {}
    except Exception:
        return 503, {}
    finally:
        _close(proc)
