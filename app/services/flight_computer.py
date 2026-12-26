"""7C.8A: bounded, per-reader flight calculations. No transport, actions or I/O."""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Callable


@dataclass(frozen=True, slots=True)
class Sample:
    time_ms: int
    speed: float | None
    vertical: float | None
    radar: float | None
    heading: float | None
    hydrogen: float | None  # fraction, not the rounded percentage displayed by 7B


@dataclass(frozen=True, slots=True)
class FlightReport:
    measured: dict
    calculated: dict
    estimated: dict
    clock: str
    samples: int
    span_ms: int


def _rate(window, field: Callable[[Sample], float | None], *, circular=False):
    """Require contiguous valid readings; never bridge a bad sample."""
    previous = field(window[0])
    if previous is None:
        return None
    delta = 0.0
    for sample in window[1:]:
        value = field(sample)
        if value is None:
            return None
        step = value - previous
        if circular:
            step = (step + 180) % 360 - 180
            if step == -180:  # no unique direction
                return None
        delta += step
        previous = value
    return 1000 * delta / (window[-1].time_ms - window[0].time_ms)


def _steady(window, field, minimum):
    """Positive rate of decrease, with agreement across both halves."""
    last, current = field(window[-2]), field(window[-1])
    if last is None or current is None or current > last:
        return None
    middle = (window[0].time_ms + window[-1].time_ms) / 2
    pivot = min(range(len(window)), key=lambda i: abs(window[i].time_ms - middle))
    if not 0 < pivot < len(window) - 1:
        return None
    a = _rate(window[:pivot + 1], field)
    b = _rate(window[pivot:], field)
    if a is None or b is None or max(a, b) > -minimum:
        return None
    if abs(a - b) > 0.25 * max(abs(a), abs(b)):
        return None
    return -_rate(window, field)


def _rounded(value, digits=3):
    return None if value is None else round(value, digits)


class FlightComputer:
    """One continuous segment. At 20 Hz retain ~30 seconds of numeric samples."""
    WINDOW_MS = 30_000
    MAX_SAMPLES = 1201
    MAX_GAP_MS = 1000

    def __init__(self):
        self._history: deque[Sample] = deque(maxlen=self.MAX_SAMPLES)
        self.reset()

    def reset(self):
        self._history.clear()
        self._context = None
        self._sequence = None
        self._arrival = None
        self._distance = None
        self._fuel_start = None
        self._boost = None
        self.report: FlightReport | None = None

    def update(self, sample: Sample, *, sequence, arrival, context, clock, measured):
        history = self._history
        if history and (self._context != context or sequence != self._sequence + 1
                        or not 0 < sample.time_ms - history[-1].time_ms <= self.MAX_GAP_MS
                        or not 0 <= arrival - self._arrival <= self.MAX_GAP_MS / 1000):
            self.reset()
        self._context, self._sequence, self._arrival = context, sequence, arrival
        previous = history[-1] if history else None
        if previous and previous.speed is not None and sample.speed is not None:
            dt = (sample.time_ms - previous.time_ms) / 1000
            self._distance = (self._distance or 0) + (sample.speed + previous.speed) * dt / 2
        else:
            self._distance = None
        if (not previous or sample.hydrogen is None or previous.hydrogen is None
                or measured.get("boostEngaged") != self._boost
                or sample.hydrogen > previous.hydrogen
                or previous.hydrogen - sample.hydrogen > 0.02):
            self._fuel_start = sample.time_ms
        self._boost = measured.get("boostEngaged")
        history.append(sample)
        while sample.time_ms - history[0].time_ms > self.WINDOW_MS:
            history.popleft()
        span = sample.time_ms - history[0].time_ms
        speed_rate = vertical = heading_rate = closure = burn = None
        stop_time = stop_distance = terrain_time = endurance = None
        flying = measured["landed"] is False and measured["drive"] != "TRAVELING"
        if flying and span >= 1000:
            recent = []
            for point in reversed(history):
                recent.append(point)
                if sample.time_ms - point.time_ms >= 1000:
                    break
            recent.reverse()
            speed_rate = _rate(recent, lambda s: s.speed)
            heading_rate = _rate(recent, lambda s: s.heading, circular=True)
            if all(s.vertical is not None for s in recent):
                integral = sum((a.vertical + b.vertical) * (b.time_ms - a.time_ms) / 2
                               for a, b in zip(recent, recent[1:]))
                vertical = integral / (sample.time_ms - recent[0].time_ms)
            # Zero on the ground is a valid reading, but not a terrain prediction.
            if all(s.radar is not None and s.radar > 0 for s in recent):
                closure = -_rate(recent, lambda s: s.radar)
                descent = _steady(recent, lambda s: s.radar, 0.5)
                if (descent and vertical is not None and sample.vertical < -0.5
                        and abs(vertical + descent) <= 0.25 * descent
                        and sample.radar / descent <= 60):
                    terrain_time = sample.radar / descent
            braking = _steady(recent, lambda s: s.speed, 0.5)
            if braking and 0 < sample.speed <= braking * 60:
                stop_time = sample.speed / braking
                stop_distance = sample.speed * stop_time / 2
        if flying and sample.time_ms - self._fuel_start >= 15_000:
            fuel = [s for s in history if s.time_ms >= self._fuel_start]
            if fuel[-1].time_ms - fuel[0].time_ms >= 15_000:
                rate = _steady(fuel, lambda s: s.hydrogen, 0.000001)
                if rate and sample.hydrogen > 0:
                    burn = rate * 6000  # fraction/s -> percentage points/min
                    endurance = sample.hydrogen / rate
        self.report = FlightReport(
            measured=measured,
            calculated={
                "speedChangeMps2": _rounded(speed_rate),
                "meanVerticalMps": _rounded(vertical),
                "headingRateDegS": _rounded(heading_rate),
                "terrainClosureMps": _rounded(closure),
                "segmentDistanceM": _rounded(self._distance) if flying else None,
                "hydrogenPctPerMin": _rounded(burn, 5),
            },
            estimated={
                "terrainSeconds": _rounded(terrain_time, 1),
                "stopSeconds": _rounded(stop_time, 1),
                "stopDistanceM": _rounded(stop_distance, 1),
                "hydrogenSeconds": _rounded(endurance, 1),
            },
            clock=clock, samples=len(history), span_ms=span,
        )
