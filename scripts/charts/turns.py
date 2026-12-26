"""Whose turn it is to ask Yahoo, for everything the portfolio figures are read from. Yahoo publishes no limit, so this begins with as
many requests at once as the app always made, takes one more after each good answer, and steps back at the first refusal.

What a person asks for by itself (a chart, a search, the watchlist) does not come here: it is sent at once, whatever else is waiting.
"""
import functools
import threading

MOST = 12                       # requests under way at once when all goes well. Set it to 8 to never ask faster than before
USUAL = min(8, MOST)            # where it begins, and the most for a while after a refusal
FEWEST = min(2, USUAL)
SLOW, SLOWEST = 60, 960         # seconds without going faster after a refusal: twice as long each time, until an hour has gone well
REST = 20                       # seconds in which nothing is asked, once Yahoo refuses everything. Then one request tries it


class Refused(LookupError):
    """Yahoo turned the request away. This says nothing about what was asked for: do not keep it as "there is none"."""

    def __init__(self):
        super().__init__("Yahoo Finance is turning requests away for the moment.")


def none_when_refused(cached):
    """A cached() that gives None for what was refused, and does not keep that None."""
    @functools.wraps(cached)
    def call(*args):
        try:
            return cached(*args)
        except Refused:
            return None
    return call


class Turns:
    def __init__(self, now):
        self.now, self.changed = now, threading.Condition()
        self.asking, self.limit, self.top = 0, USUAL, MOST                    # under way; how many may be; what that may grow to just now
        self.slow, self.slow_until, self.shut_until = SLOW, float("-inf"), 0.0
        self.steps, self.answered = 0, True                                   # times it stepped back; whether anything was answered since
        self.blamed = None                                                    # the request that made it step back last
        self.refused = 0                                                      # requests that were given up

    def ask(self, send):
        """What send() returns, once it is its turn. It is sent again when Yahoo refuses it but still answers others."""
        me = object()
        for tries in range(4):
            with self.changed:
                while self.asking >= self.limit and self.now() >= self.shut_until:
                    self.changed.wait()                                       # something is under way, and wakes this when it ends
                if self.now() < self.shut_until:
                    self.refused += 1
                    raise Refused
                self.asking += 1
                step = self.steps
            why = None
            try:
                answer = send()
            except Exception as e:
                why = e
                if not is_refusal(e):
                    raise
            finally:
                with self.changed:
                    self.asking -= 1
                    if why is None:
                        self.went_well()
                    elif is_refusal(why):
                        self.was_refused(step, why, me)
                    self.changed.notify_all()                                 # all, as the limit may have grown by more than one place
            if why is None:
                return answer
            if tries and self.answered and not too_many(why):                 # about this one symbol, it seems: an error like any other
                break
        if not too_many(why):
            raise why
        with self.changed:
            self.refused += 1
        raise Refused

    def ask_now(self, send):
        """The same for what a person waits for: it goes ahead of the queue, and takes its turn only when Yahoo refuses it."""
        if self.now() >= self.shut_until:
            try:
                return send()
            except Exception as e:
                if not is_refusal(e):
                    raise
        return self.ask(send)

    def went_well(self):
        if self.now() < self.shut_until:                                      # sent before that, so it says nothing about now
            return
        self.answered = True
        if self.now() >= self.slow_until:
            self.top = MOST
        if self.limit < self.top:
            self.limit += 1

    def was_refused(self, step, why, who):
        wait, fewest = getattr(why, "wait", 0), FEWEST if too_many(why) else USUAL
        if step != self.steps and not wait:                                   # sent before the last step back
            return
        if who is self.blamed and not too_many(why):                          # the same one again says nothing about the others
            return
        if wait or not self.answered and self.limit <= fewest:                # Yahoo says how long, or fewer at once did not help either
            self.limit, self.top, self.answered = 1, USUAL, False
            self.shut_until = self.now() + max(REST, min(wait, 900))
        else:
            self.steps, self.answered, self.blamed = self.steps + 1, False, who
            self.top = max(fewest, self.limit // 2)
            self.limit = min(self.limit, self.top)
        self.slow = min(2 * self.slow, SLOWEST) if self.now() < self.slow_until + 3600 else SLOW
        self.slow_until = self.now() + self.slow


def too_many(error):
    return getattr(error, "code", 0) in (429, 999)


def is_refusal(error):
    """Too many requests, forbidden, or a connection that was dropped."""
    return too_many(error) or getattr(error, "code", 0) == 403 or isinstance(getattr(error, "reason", error), ConnectionError)
