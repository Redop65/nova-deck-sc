"""Read-only contract projection. One bounded journal per telemetry reader."""
from collections import deque

from app.services.collector import Collector


def _text(value, limit=128):
    return " ".join(value.split())[:limit] or None


class MissionTracker:
    def __init__(self):
        self.history = deque(maxlen=24)
        self.sequence = 0
        self.collector = Collector()
        self.reset()

    def reset(self):
        self.collector.leave()
        self.collector.location = ()
        # A reconnect is not evidence that the player dropped a contract.
        self.state = "unknown"
        self.revision = self.key = self.current = None

    def _record(self, event, at):
        self.sequence += 1
        self.history.appendleft(dict(self.current, event=event, at=at, sequence=self.sequence))

    def observe(self, frame, at):
        if not frame.actor.HasField("state"):
            self.reset()
            return
        actor = frame.actor.state
        # SDK IDs stay in memory and are never interpreted as UEX numeric IDs.
        self.collector.location = tuple((loc.id[:128], _text(loc.display_name))
                                        for loc in actor.location.hierarchy[:8])
        if not actor.HasField("tracked_contract"):
            if self.state == "idle":
                return
            if self.current:
                self._record("untracked", at)
            self.collector.leave()
            self.revision = self.key = self.current = None
            self.state = "idle"
            return

        tracked = actor.tracked_contract
        if not tracked.HasField("details"):
            # Details arrive once per revision, sometimes several frames late.
            if tracked.revision != self.revision:
                self.state = "pending"
            return
        d = tracked.details
        deadline = d.ends_at_unix_ms if d.HasField("ends_at_unix_ms") else None
        done, total = d.objectives_completed, d.objectives_total
        valid = 0 <= done <= total <= 1_000_000
        item = {
            "title": _text(d.title), "giver": _text(d.giver_name),
            "objective": _text(d.current_objective.text, 384),
            "completed": done if valid else None, "total": total if valid else None,
            "endsAt": deadline if deadline and 0 < deadline < 253402300800000 else None,
        }
        # Definition IDs may repeat across accepts. Never expose them to clients.
        key = d.contract_id[:256] or (item["title"], item["giver"])
        changed = self.key != key or (self.current is not None and (
            self.current["endsAt"] != item["endsAt"] or
            (item["completed"] or 0) < (self.current["completed"] or 0)))
        self.revision, self.state = tracked.revision, "active"
        if not changed and item == self.current:
            return
        self.key, self.current = key, item
        self._record("tracked" if changed else "updated", at)
        self.collector.observe(item, self.sequence, at, changed)

    def project(self, *, text, now_ms):
        def public(item):
            fields = ("completed", "total", "endsAt", "event", "at", "sequence")
            if text:
                fields += ("title", "giver", "objective")
            return {name: item[name] for name in fields if name in item}

        result = {"state": self.state, "restricted": not text,
                  "history": [public(entry) for entry in self.history]}
        if text:
            result["collectionRevision"] = self.collector.revision
        if self.state == "active":
            result.update(public(self.current))
            end = self.current["endsAt"]
            if end is not None:
                result["seconds"] = max(0, (end - now_ms + 999) // 1000)
        return result
