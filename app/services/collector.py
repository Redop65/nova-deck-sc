"""Observed tracking intervals, not proof of an accepted or completed mission."""
from collections import deque
import re
from secrets import token_hex

from app.services.geography import words


def operation(text):
    phrase = " ".join(words(text or ""))
    pickup = re.search(r"\b(pick up|pickup|collect|retrieve|recoge|recoger|recolecta|recolectar|retira|retirar)\b", phrase)
    delivery = re.search(r"\b(deliver|drop off|entrega|entregar|deposita|depositar)\b", phrase)
    if pickup and delivery:
        return "review"
    if pickup or delivery:
        return "pickup" if pickup else "delivery"
    return "visit" if re.search(r"\b(travel to|go to|visit|viaja a|ve a|visita)\b", phrase) else "review"


class Collector:
    def __init__(self):
        self.records = deque(maxlen=32)
        self.revision = token_hex(12)
        self.current = None
        self.location = ()

    def leave(self):
        if self.current:
            self.revision = token_hex(12)
            self.current = None

    def observe(self, item, sequence, at, new):
        if new or self.current is None:
            self.current = dict(id=sequence, title=item["title"], giver=item["giver"], steps=[])
            self.records.appendleft(self.current)
        record = self.current
        record.update(at=at, completed=item["completed"], total=item["total"], endsAt=item["endsAt"])
        steps = record["steps"]
        text = item["objective"]
        if not steps or (text and steps[-1]["text"] != text):
            steps.append(dict(id=sequence, text=text, action=operation(text), at=at))
            del steps[:-8]
        self.revision = token_hex(12)

    def edit(self, change):
        if not isinstance(change, dict) or set(change) != {"revision", "step", "action", "destination"}:
            raise ValueError
        if change["revision"] != self.revision:
            raise LookupError
        name, action = change["destination"], change["action"]
        if (type(change["step"]) is not int or action not in ("pickup", "delivery", "visit")
                or not isinstance(name, str) or not name.strip() or len(name) > 120 or not name.isprintable()):
            raise ValueError
        for record in self.records:
            for step in record["steps"]:
                if step["id"] == change["step"]:
                    step["manual"] = dict(action=action, destination=name.strip())
                    self.revision = token_hex(12)
                    return
        raise LookupError

    def view(self, geo):
        records = [{**r, "steps": [dict(step) for step in r["steps"]]} for r in self.records]
        resolved = {}
        for record in records:
            for step in record["steps"]:
                manual = step.get("manual")
                text = manual["destination"] if manual else step["text"]
                if text not in resolved:
                    resolved[text] = geo.resolve(text)
                candidates = resolved[text]
                step["candidates"] = candidates
                if manual:
                    step.update(action=manual["action"], destination=text, confidence="manual")
                elif len(candidates) == 1 and step["action"] != "review":
                    match = candidates[0]
                    step.update(destination=match["name"], confidence="matched")
                else:
                    step["confidence"] = "review" if candidates else "unknown"
        return dict(revision=self.revision, records=records,
                    current=self.current["id"] if self.current else None)
