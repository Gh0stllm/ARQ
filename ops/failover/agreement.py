"""Crash recovery over direct authenticated peer reads. No keys or fixture traffic."""
import time
from collections import defaultdict
from coordination import REPORT, NONE, digest, leader, require


def agreement(state, target, source, publish, pull, fetch, replay, *, timeout=.85):
    """Each report comes directly from its pinned peer. A relay cannot vote for another seat.
    On timeout the caller must keep the journal. The result still needs signed selection.
    """
    me, scope = state.seat, state.scope
    deadline = time.monotonic() + 32
    current = -1
    local = None
    next_check = target + 1
    while time.monotonic() < deadline:
        now = time.monotonic()
        if now >= next_check:
            if replay():
                return None
            next_check = now + .65
        view = max(state.promised(), int(max(0,now-target) / timeout))
        if current != view:
            local = state.prepare(view)
            current = view
            publish('promise', local)
            if REPORT.unpack(local)[3] >= 0:
                publish('accepted', state.recover(REPORT.unpack(local)[4]))
        rows = [(me, local)]
        rows.extend(pull('promise'))
        promises = []
        accepted = defaultdict(list)
        seen = set()
        suppliers = defaultdict(list)
        for peer, wire in rows:
            if type(peer) is not int or not 0 <= peer < 12 or peer in seen or len(wire) != REPORT.size:
                continue
            tag, sender, promised, ballot, tx = REPORT.unpack(wire)
            if tag != scope or peer != sender or not -1 <= ballot <= promised or (ballot == -1) != (tx == NONE):
                continue
            seen.add(peer)
            if promised == view:
                promises.append((peer,wire))
            if ballot >= 0:
                suppliers[tx].append(peer)
                accepted[ballot,tx].append((peer,wire))

        def obtain(tx):
            if tx == NONE:
                return source(view)
            for holder in suppliers[tx]:
                body = state.recover(tx) if holder == me else fetch(holder,'accepted')
                if body and digest(body) == tx:
                    return body
            raise LookupError('accepted body unavailable')

        winners = [k for k,group in accepted.items() if len(group) >= 8]
        require(len(winners) <= 1)
        if winners:
            ballot, tx = winners[0]
            try:
                body = obtain(tx)
            except LookupError:
                time.sleep(.025)
                continue
            return ballot, state.decision(accepted[ballot,tx],body)
        primary = leader(state.height,view)
        if me == primary and len(promises) >= 8:
            try:
                body = state.offer(view,promises,obtain)
                publish('offer', scope + view.to_bytes(4,'big') + body)
            except LookupError:
                pass
        if REPORT.unpack(local)[3] < view:
            wire = fetch(primary,'offer')
            if wire and wire.startswith(scope + view.to_bytes(4,'big')):
                body = wire[36:]
                local = state.accept(primary,view,body)
                publish('accepted',body)
                publish('promise',local)
        time.sleep(.024)
    raise TimeoutError('proposal recovery required')
