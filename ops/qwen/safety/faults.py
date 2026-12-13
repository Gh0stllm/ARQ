"""Fault schedule used exclusively by the disposable portable rehearsal."""


class Schedule:
    # One normal prefix before each fault. A deadline keeps the jobs in Gate,
    # so no fault can change until the prior result has actually been consumed.
    def __init__(self):
        self.completed = 0
        self.mode = None

    def observe(self, decision):
        if decision == 'deadline':
            return
        expected = self.mode or 'ready'
        if decision != expected:
            raise RuntimeError(f'expected {expected}, received {decision}')
        self.completed += 1
        self.mode = {1: 'disagreement', 3: 'unavailable'}.get(self.completed)
