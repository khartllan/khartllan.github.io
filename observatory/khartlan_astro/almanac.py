"""Experimental Khartlan civil calendars and ephemeris-backed observing days.

Civil dates count whole mean solar days at a chosen fixed meridian. The
reference-orbit Calendar remains independent, including its fractional day.
This module never assigns a calendar to a historical culture.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from functools import lru_cache
import json
import math

import numpy as np

from . import analysis, radiation, sky, system
from .queries import _horizon
from .time import Calendar, PERIOD, SOL

YEAR_DAYS = PERIOD / SOL
_DEFAULT_MONTHS = (33, 33, 34) * 4
_MOONS = tuple(body["name"] for body in system.SAT_ELS)


def lunar_periods():
    """Mean inertial and relative cycles, accounting for nodal precession."""
    result = {}
    for body in system.SAT_ELS:
        rate = body["n"] + body["node_dot"]
        result[body["name"]] = {
            "sidereal_days": math.tau / rate / SOL,
            "synodic_days": math.tau / (rate - math.tau / PERIOD) / SOL,
        }
    return result


def _check_int(value, lower, upper):
    if type(value) is not int or not lower <= value <= upper:
        raise ValueError(f"Expected an integer from {lower} to {upper}")


@dataclass(frozen=True)
class CivilRule:
    """Year 0 starts at the midnight containing the reference epoch, plus offset.

    Leap count before year y is floor(y * extras / cycle + 1/2), including y<0.
    Solar calendars append one day to the last month of each leap year.
    Mean lunar calendars append a month. They round cumulative mean lunations
    to whole days; month boundaries do not assert an observed conjunction.
    """
    basis: str = "solar"
    epoch: int = 0
    offset: int = 0
    meridian: float = 0.
    cycle: int = 753
    extras: int = 725
    months: tuple[int, ...] = _DEFAULT_MONTHS
    lunar_months: int = 27
    bundles: int = 1

    def __post_init__(self):
        if self.basis not in ("solar", *_MOONS):
            raise ValueError("Unknown calendar basis")
        _check_int(self.epoch, -100000, 100000)
        _check_int(self.offset, -1000000, 1000000)
        if type(self.meridian) not in (float, int) or not -180 <= self.meridian <= 180:
            raise ValueError("Invalid calendar meridian")
        _check_int(self.cycle, 1, 10000)
        _check_int(self.extras, 0, self.cycle)
        if not isinstance(self.months, (list, tuple)) or not 1 <= len(self.months) <= 60:
            raise ValueError("Expected from 1 to 60 month lengths")
        for n in self.months:
            _check_int(n, 1, 90)
        object.__setattr__(self, "months", tuple(self.months))
        _check_int(self.lunar_months, 1, 60)
        _check_int(self.bundles, 1, 90)
        if self.basis != "solar" and not 1 <= self.mean_month_days <= 90:
            raise ValueError("Mean month must last 1 to 90 days")

    @classmethod
    def parse(cls, raw):
        if not isinstance(raw, dict):
            raise ValueError("Expected a calendar rule")
        try:
            return cls(**raw)
        except TypeError as exc:
            raise ValueError("Unknown calendar field") from exc

    @property
    def mean_month_days(self):
        return lunar_periods()[self.basis]["synodic_days"] * self.bundles

    @property
    def mean_year_days(self):
        extra = self.extras / self.cycle
        if self.basis == "solar":
            return sum(self.months) + extra
        return self.mean_month_days * (self.lunar_months + extra)

    def leap_count(self, year):
        return (2 * year * self.extras + self.cycle) // (2 * self.cycle)

    def is_leap(self, year):
        return self.leap_count(year + 1) != self.leap_count(year)

    def _months_before(self, year):
        return year * self.lunar_months + self.leap_count(year)

    def year_start(self, year):
        """Whole days elapsed since rule epoch (with sign)."""
        if self.basis == "solar":
            return year * sum(self.months) + self.leap_count(year)
        return round(self._months_before(year) * self.mean_month_days)

    def lengths(self, year):
        if self.basis == "solar":
            return [*self.months[:-1], self.months[-1] + self.is_leap(year)]
        first = self._months_before(year)
        last = self._months_before(year + 1)
        period = self.mean_month_days
        starts = [round(i * period) for i in range(first, last + 1)]
        return [b-a for a, b in zip(starts, starts[1:])]

    def epoch_day(self, ref):
        return self._day_number(ref, ref.to_seconds(self.epoch)) + self.offset

    def _day_number(self, ref, t):
        # Compare with the inverse's exact floating-point boundaries. Dividing
        # by the mean day can land just before a midnight, even at day 32.
        i = math.floor(t / SOL + self.meridian / 360)
        if t < ref.solar_seconds(i, lon=self.meridian):
            i -= 1
        elif t >= ref.solar_seconds(i+1, lon=self.meridian):
            i += 1
        return i

    def to_seconds(self, ref: Calendar, year, month, day, hour=0, minute=0, second=0.):
        """Convert a signed year and 1-based month/day to absolute SI seconds."""
        _check_int(year, -1000000000, 1000000000)
        lengths = self.lengths(year)
        _check_int(month, 1, len(lengths))
        _check_int(day, 1, lengths[month-1])
        index = self.epoch_day(ref) + self.year_start(year) + sum(lengths[:month-1]) + day-1
        return ref.solar_seconds(index, hour, minute, second, lon=self.meridian)

    def from_seconds(self, ref: Calendar, t):
        if not math.isfinite(t):
            raise ValueError("Expected a finite time")
        absolute = self._day_number(ref, t)
        elapsed = (t - ref.solar_seconds(absolute, lon=self.meridian)) * (86400 / SOL)
        if abs(elapsed-round(elapsed)) < max(2*math.ulp(t), 1.e-8) and round(elapsed) < 86400:
            elapsed = round(elapsed)
        elapsed = min(elapsed, math.nextafter(86400., 0.))
        h, rest = divmod(elapsed, 3600)
        minute, sec = divmod(rest, 60)
        index = absolute - self.epoch_day(ref)
        year = math.floor(index / self.mean_year_days)
        while self.year_start(year) > index:
            year -= 1
        while self.year_start(year+1) <= index:
            year += 1
        dy = index - self.year_start(year)
        month, day = 1, dy + 1
        for length in self.lengths(year):
            if day <= length:
                break
            day -= length
            month += 1
        return dict(year=year, month=month, day=day, hour=int(h), minute=int(minute), second=sec)

    def summary(self, ref, t, years=1000):
        _check_int(years, -100000, 100000)
        date = self.from_seconds(ref, t)
        y = date["year"]
        return dict(date=date, lengths=self.lengths(y), leap=self.is_leap(y),
                    mean_year_days=self.mean_year_days, epoch_s=self.to_seconds(ref, 0, 1, 1),
                    change_days=self.year_start(years) - years * YEAR_DAYS,
                    mean_change_days=(self.mean_year_days - YEAR_DAYS) * years,
                    trajectory=[dict(years=n, actual=self.year_start(n) - n * YEAR_DAYS,
                                     mean=(self.mean_year_days - YEAR_DAYS) * n)
                                for n in (100, 500, 1000, 10000, 40000)])


def presets():
    """Examples for worldbuilding. Names and cultural attribution belong to clients."""
    return {
        "modern": CivilRule(),
        "fixed": CivilRule(months=(*_DEFAULT_MONTHS[:-1], 35), cycle=1, extras=0),
        "thirty": CivilRule(cycle=30, extras=29),
        "season": CivilRule(cycle=24, extras=23),
        "lunar": CivilRule(basis="Nussalente", cycle=8, extras=1),
    }


@lru_cache(maxsize=64)
def _nearest_perihelion(eph, nominal_s):
    """Closest modelled perihelion in a bounded window, never an extrapolation."""
    lo, hi = eph.bounds
    if not lo <= nominal_s <= hi:
        return None
    a, b = max(lo, nominal_s-.45*PERIOD), min(hi, nominal_s+.45*PERIOD)
    times = [p["t_s"] for p in analysis.apsides(eph, a, b) if p["kind"] == "perihelion"]
    if a == 0:
        # By construction the initial state is a perihelion. The extrema
        # solver otherwise omits endpoints with no neighbouring samples.
        times.append(0.)
    return min(times, key=lambda t: abs(t-nominal_s), default=None)


def perihelion_comparison(atlas, selected_year=None):
    """Phase offset from each reference New Year and its change since year zero.

    These are local phase differences without counting whole orbital cycles.
    Missing perihelia are left undefined, including holes at the coverage limits.
    """
    ref = atlas.calendar
    years = [0, 100, 500, 1000, 5000, 9000]
    if selected_year is not None:
        _check_int(selected_year, -100000, 100000)
        if selected_year not in years:
            years.append(selected_year)
    modern = presets()["modern"]
    rows = []
    for y in years:
        nominal = ref.to_seconds(y)
        peak = _nearest_perihelion(atlas.eph, nominal)
        offset = None if peak is None else (peak-nominal) / SOL
        origin = rows[0]["offset_days"] if rows else offset
        change = None if origin is None or offset is None else offset-origin
        rows.append(dict(year=y, nominal_s=nominal, perihelion_s=peak,
                         offset_days=offset, change_days=change,
                         modern_mean_days=(modern.mean_year_days-YEAR_DAYS)*y,
                         modern_actual_days=modern.year_start(y)-YEAR_DAYS*y))
    return dict(rows=rows, window_years=.45, model_id=atlas.eph.model_id,
                method=atlas.eph.method)


def _moon_samples(eph, times, site):
    """Topocentric phase before eclipse dimming, matching sky_at()."""
    positions = eph.positions(times)
    satellites = system.satellite_positions(times)
    basis = sky.observer_basis(site["lat"], site["lon"], times)
    result = {}
    for moon in _MOONS:
        fields, _ = sky._body_fields(moon, positions, satellites, basis,
                                     site["height_m"], site["horizon"])
        result[moon] = dict(fraction=fields["illuminated_fraction"].round(7).tolist(),
                            waxing=fields["waxing"].tolist(),
                            shadow=fields["in_shadow"].tolist())
    return result


def _day(atlas, midnight, site):
    """Hagan's visible intervals in one civil day; include every terrain crossing."""
    lo, hi = atlas.eph.bounds
    begin, end = max(midnight, lo), min(midnight + SOL, hi)
    first = atlas.sky_at(begin, **site)
    visible = first["hagan"]["above_horizon"]
    previous = begin
    visible_s = 0.
    intervals, crossings = [], []
    if begin < end:
        rows = atlas.find_events(begin, end, kind="rise_set", body="Hagan", **site)["events"]
        for row in rows:
            when = row["peak_s"]
            if visible and when > previous:
                visible_s += when - previous
                intervals.append([previous, when])
            previous = when
            visible = row["classification"] == "rise"
            crossings.append(dict(t_s=when, kind=row["classification"]))
        if visible and end > previous:
            visible_s += end - previous
            intervals.append([previous, end])
    samples = np.linspace(begin, end, 97)
    return dict(midnight_s=midnight, start_s=begin, end_s=end,
                partial=midnight < lo or midnight + SOL > hi,
                visible_intervals_s=intervals, crossings=crossings,
                daylight_hours=visible_s / SOL * 24,
                phases=_moon_samples(atlas.eph, samples, site))


def _season(atlas, t, lat):
    ref = atlas.calendar
    year = ref.from_seconds(t)["year"]
    start = max(atlas.eph.bounds[0], ref.to_seconds(year))
    end = min(atlas.eph.bounds[1], ref.to_seconds(year + 1))
    if end <= start:
        return None
    points = np.linspace(start, end, 101)
    _, distance, _, _, _, mean = radiation._rotation(atlas.eph, points, lat)
    peaks = analysis.apsides(atlas.eph, start, end)
    if start == 0:
        peaks.insert(0, dict(t_s=0., body="Khartlan", kind="perihelion",
                             distance_m=float(distance[0])))
    return dict(start_s=start, end_s=end, apsides=peaks,
                distance_au=(distance/system.AU).tolist(), mean_w_m2=mean.tolist())


def almanac(atlas, t, rule, *, lat=0., lon=0., height_m=0., horizon=None):
    """Selected civil month, topocentric daylight and reference orbital context."""
    lo, hi = atlas.eph.bounds
    if not lo <= t <= hi:
        raise ValueError("Almanac instant outside coverage")
    site = dict(lat=lat, lon=lon, height_m=height_m, horizon=horizon)
    sky.validate_observer(lat, lon, height_m)
    sky.horizon_deg(0., horizon)
    ref = atlas.calendar
    entry = rule.summary(ref, t)
    date = entry["date"]
    y, m = date["year"], date["month"]
    length = entry["lengths"][m-1]
    first = rule.to_seconds(ref, y, m, 1)
    midday = first + (np.arange(length) + .5) * SOL
    noon_mask = (midday >= lo) & (midday <= hi)
    phases = _moon_samples(atlas.eph, midday[noon_mask], site) if noon_mask.any() else {}
    days = []
    i = 0
    for j in range(length):
        start = first + j * SOL
        a, b = max(start, lo), min(start + SOL, hi)
        item = dict(midnight_s=start, available=a < b or a == hi == start, phases=None)
        if noon_mask[j]:
            item["phases"] = {name: {k: v[i] for k, v in fields.items()}
                              for name, fields in phases.items()}
            i += 1
        days.append(item)
    midnight = rule.to_seconds(ref, y, m, date["day"])
    return dict(t_s=t, rule=asdict(rule), summary=entry, days=days,
                day=_day(atlas, midnight, site), periods=lunar_periods(),
                season=_season(atlas, t, lat), year_days=YEAR_DAYS,
                model_id=atlas.eph.model_id, epoch_year=ref.epoch_year)


def query(atlas, op, params):
    """Read-only HTTP adapter. Rule JSON is evaluated as data only."""
    if op != "almanac":
        raise ValueError("Unknown almanac operation")
    try:
        mode = params.get("mode", "month")
        ref = atlas.calendar
        if mode == "perihelion":
            return perihelion_comparison(atlas, int(params["year"]) if "year" in params else None)
        if mode == "presets":
            return dict(rules={k: asdict(v) for k, v in presets().items()},
                        periods=lunar_periods(), year_days=YEAR_DAYS)
        if mode == "convert":
            rule = CivilRule.parse(json.loads(params.get("rule", "{}")))
            t = rule.to_seconds(ref, int(params["year"]), int(params["month"]), int(params["day"]),
                                int(params.get("hour", 0)), int(params.get("minute", 0)),
                                float(params.get("second", 0.)))
            if not atlas.eph.bounds[0] <= t <= atlas.eph.bounds[1]:
                raise ValueError("Date outside coverage")
            return dict(t_s=t, date=rule.from_seconds(ref, t), reference=ref.from_seconds(t))
        t = float(params["t"])
        if not atlas.eph.bounds[0] <= t <= atlas.eph.bounds[1]:
            raise ValueError("Date outside coverage")
        if mode == "preview":
            rules = json.loads(params.get("rules", "[{}]"))
            if not isinstance(rules, list) or not 1 <= len(rules) <= 50:
                raise ValueError("Expected from 1 to 50 rules")
            years = int(params.get("years", 1000))
            return dict(years=years, year_days=YEAR_DAYS, periods=lunar_periods(),
                        summaries=[CivilRule.parse(r).summary(ref, t, years) for r in rules])
        if mode != "month":
            raise ValueError("Unknown almanac mode")
        rule = CivilRule.parse(json.loads(params.get("rule", "{}")))
        return almanac(atlas, t, rule, lat=float(params.get("lat", 0.)),
                       lon=float(params.get("lon", 0.)), height_m=float(params.get("height_m", 0.)),
                       horizon=_horizon(params["horizon"]) if "horizon" in params else None)
    except (KeyError, TypeError, OverflowError, RecursionError) as exc:
        raise ValueError("Invalid almanac input") from exc
