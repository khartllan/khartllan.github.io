"""Local astronomical events in the unified Khartlan model.

All times here are elapsed SI seconds. A record belongs to the half-open
interval containing peak_s, even when its contacts fall outside that interval.
This allows independently computed blocks to be concatenated without duplicates.
"""
from dataclasses import dataclass
import math

import numpy as np

from . import system as sys
from .sky import observer_basis, vecs_to_altaz, validate_observer, horizon_deg

_MOONS = {s["name"]: s["radius"] for s in sys.SAT_ELS}
_INNER, _OUTER = [s["name"] for s in sorted(sys.SAT_ELS, key=lambda s: s["d"])]
_NAMES = {name.casefold(): name for name in (*sys.NAMES, *_MOONS) if name != "Khartlan"}
KINDS = ("all", "solar", "lunar", "mutual", "rise_set", "approach")
_STEP = 3600.0


def _norm(v):
    return np.linalg.norm(v, axis=-1)


def _angle(a, b):
    return np.arctan2(_norm(np.cross(a, b)), np.sum(a*b, axis=-1))


def _overlap(separation, target_radius, cover_radius):
    """Fraction of the target disc covered in the angular tangent plane."""
    d, r, s = map(float, (separation, target_radius, cover_radius))
    if d >= r+s:
        return 0.0
    if d <= abs(r-s):
        return min(1., (s/r)**2)
    x = (d*d + r*r - s*s) / (2*d)
    a = math.acos(max(-1., min(1., x/r)))
    b = math.acos(max(-1., min(1., (d-x)/s)))
    area = r*r*a + s*s*b - d*math.sqrt(max(0., r*r-x*x))
    return max(0., min(1., area / (math.pi*r*r)))


def _minima(func, grid, sampled):
    """Bracket local minima even when *no* grid sample is inside contact."""
    idx = np.flatnonzero((sampled <= np.r_[np.inf, sampled[:-1]]) &
                         (sampled < np.r_[sampled[1:], np.inf]))
    if not len(idx):
        return np.empty(0)
    lo = grid[np.maximum(0, idx-1)]
    hi = grid[np.minimum(len(grid)-1, idx+1)]
    # Independent golden sections, advanced in one vectorized ephemeris call.
    ratio = (math.sqrt(5)-1)/2
    left, right = hi-ratio*(hi-lo), lo+ratio*(hi-lo)
    a, b = func(left), func(right)
    for _ in range(31):
        lower = a < b
        lo, hi = np.where(lower, lo, left), np.where(lower, right, hi)
        z = np.where(lower, hi-ratio*(hi-lo), lo+ratio*(hi-lo))
        f = func(z)
        left, right = np.where(lower, z, right), np.where(lower, left, z)
        a, b = np.where(lower, f, b), np.where(lower, a, f)
    t = (lo+hi)*.5
    # A monotone curve ending at the ephemeris edge is not a conjunction.
    return t[(t > grid[0]+.01) & (t < grid[-1]-.01)]


def _zeros(func, lo, hi, negative_left):
    """Refine independent sign changes. Endpoints can be arrays."""
    for _ in range(25):
        t = (lo+hi)*.5
        advance = (func(t) < 0) == negative_left
        lo, hi = np.where(advance, t, lo), np.where(advance, hi, t)
    return (lo+hi)*.5


def _contacts(gap, peaks, bounds):
    """Find both contacts; a missing contact at the data limit is NaN."""
    n = len(peaks)
    times = np.tile(peaks, 2)
    before = np.arange(2*n) < n
    # The longest outer-moon penumbral half-duration is below 3 hours.
    outside = np.clip(times + np.where(before, -21600., 21600.), *bounds)
    has_root = gap(outside) >= 0
    t = _zeros(gap, np.minimum(outside, times), np.maximum(outside, times), ~before)
    t[~has_root] = np.nan
    return t[:n], t[n:]


def _optional(value):
    return float(value) if np.isfinite(value) else None


def _target(value):
    if not isinstance(value, str) or value.casefold() not in _NAMES:
        raise ValueError("Unknown observing target")
    return _NAMES[value.casefold()]


@dataclass
class _Site:
    eph: object
    lat: float
    lon: float
    height_m: float
    horizon: object

    def planet(self, t):
        if hasattr(self.eph, "khartlan"):
            return self.eph.khartlan(t)
        return self.eph.positions(t)["Khartlan"]

    def offset(self, t):
        return (sys.R_KH+self.height_m)*observer_basis(self.lat, self.lon, t)[0]

    def vector(self, body, t):
        if body in _MOONS:
            centre = sys.satellite_positions(t)[body]
        elif body == "Hagan":
            centre = -self.planet(t)
        else:
            states = self.eph.positions(t)
            centre = states[body] - states["Khartlan"]
        return centre - self.offset(t)

    def horizontal(self, body, t):
        basis = observer_basis(self.lat, self.lon, t)
        alt, az = vecs_to_altaz(self.vector(body, t), *basis)
        cutoff = horizon_deg(np.nan_to_num(az), self.horizon)
        return alt, az, alt-cutoff

    def visibility(self, target, start, peak, end):
        """Measure intervals with target centre above the observer's skyline."""
        a = np.where(np.isnan(start), self.eph.bounds[0], start)
        b = np.where(np.isnan(end), self.eph.bounds[1], end)
        n = 8 if np.ndim(self.horizon) == 0 else 96
        ts = np.concatenate((np.linspace(a, peak, n, endpoint=False),
                             np.linspace(peak, b, n+1))).T
        def clearance(t):
            return self.horizontal(target, t)[2]
        mask = clearance(ts.ravel()).reshape(ts.shape) > 0
        rows, cols = np.nonzero(mask[:, 1:] != mask[:, :-1])
        edges = [[] for _ in peak]
        if len(rows):
            roots = _zeros(clearance, ts[rows, cols], ts[rows, cols+1], ~mask[rows, cols])
            for i, root in zip(rows, roots):
                edges[i].append(float(root))
        for i, points in enumerate(edges):
            if mask[i, 0]:
                points.insert(0, float(a[i]))
            if mask[i, -1]:
                points.append(float(b[i]))
            edges[i] = [[s, e] for s, e in zip(points[::2], points[1::2]) if e > s]
        return edges


def _lunar(site, moon, t):
    """Angular limits for a spherical satellite and finite Hagan disc.

    A limb is tangent to the penumbral or umbral cone when its centre is
    one satellite radius from the cone wall. In shadow-axis coordinates
    this gives d sin(separation - cone_angle) = R_KH +/- R_moon.
    """
    axis = site.planet(t)
    rel = sys.satellite_positions(t)[moon]
    d, star_dist = _norm(rel), _norm(axis)
    outer = np.arcsin((sys.R_KH+_MOONS[moon])/d)
    inner = np.arcsin((sys.R_KH-_MOONS[moon])/d)
    middle = (outer+inner)/2
    pen = middle + np.arcsin((sys.HAGAN_RADIUS+sys.R_KH)/star_dist)
    umb = middle - np.arcsin((sys.HAGAN_RADIUS-sys.R_KH)/star_dist)
    return _angle(axis, rel), (outer-inner)/2, pen, umb


def _discs(site, kind, moon, t):
    if kind == "lunar":
        return _lunar(site, moon, t)
    offset = site.offset(t)
    moons = sys.satellite_positions(t)
    occulter = moons[moon]-offset
    if kind == "solar":
        target, radius = -site.planet(t)-offset, sys.HAGAN_RADIUS
    else:
        target, radius = moons[_OUTER]-offset, _MOONS[_OUTER]
    return (_angle(occulter, target), np.arcsin(radius/_norm(target)),
            np.arcsin(_MOONS[moon]/_norm(occulter)), None)


def _disc_search(site, grid, kind, moon, start, end):
    def gap(t, level="outer"):
        sep, r, cover, umbra = _discs(site, kind, moon, t)
        if level == "inner":
            return sep - np.abs(r-(umbra if umbra is not None else cover))
        return sep - r - (umbra if level == "umbra" else cover)

    peaks = _minima(gap, grid, gap(grid))
    peaks = peaks[(peaks >= start) & (peaks < end)]
    if not len(peaks):
        return []
    peaks = peaks[gap(peaks) < 0]
    if not len(peaks):
        return []
    bounds = site.eph.bounds
    first, last = _contacts(gap, peaks, bounds)
    sep, r, cover, umbra = _discs(site, kind, moon, peaks)
    target = {"solar": "Hagan", "mutual": _OUTER, "lunar": moon}[kind]
    alt, az, clearance = site.horizontal(target, peaks)
    visible = site.visibility(target, first, peaks, last)
    rows = []
    for i, t in enumerate(peaks):
        if kind == "lunar":
            status = ("penumbral" if sep[i] >= r[i]+umbra[i] else
                      "total" if sep[i]+r[i] <= umbra[i] else "partial")
        elif sep[i] > abs(r[i]-cover[i]):
            status = "partial"
        else:
            status = "total" if cover[i] >= r[i] else "annular"
        row = dict(kind=kind, classification=status, body=moon, target=target,
                   start_s=_optional(first[i]), peak_s=float(t), end_s=_optional(last[i]),
                   separation_deg=float(np.degrees(sep[i])), alt_deg=float(alt[i]),
                   az_deg=_optional(az[i]), visible_at_peak=bool(clearance[i]>0),
                   visible=bool(visible[i]), visible_intervals_s=visible[i])
        if kind == "lunar":
            row.update(penumbra_fraction=_overlap(sep[i], r[i], cover[i]),
                       umbra_fraction=_overlap(sep[i], r[i], umbra[i]))
        else:
            row["obscured_fraction"] = _overlap(sep[i], r[i], cover[i])
        rows.append(row)
    levels = ("umbra", "inner") if kind == "lunar" else ("inner",)
    for level in levels:
        def deeper(t):
            return gap(t, level)
        idx = np.flatnonzero(deeper(peaks) < 0)
        if len(idx):
            left, right = _contacts(deeper, peaks[idx], bounds)
            for i, a, b in zip(idx, left, right):
                rows[i][level+"_start_s"] = _optional(a)
                rows[i][level+"_end_s"] = _optional(b)
    return rows


def _rise_set(site, grid, body, start, end):
    def clearance(t):
        return site.horizontal(body, t)[2]

    values = clearance(grid)
    # Include grazing arcs shorter than one coarse bin near polar latitudes.
    lows = _minima(clearance, grid, values)
    highs = _minima(lambda t: -clearance(t), grid, -values)
    times = np.unique(np.concatenate((grid, lows, highs)))
    below = clearance(times) < 0
    idx = np.flatnonzero(below[:-1] != below[1:])
    if not len(idx):
        return []
    times = _zeros(clearance, times[idx], times[idx+1], below[idx])
    alt, az, _ = site.horizontal(body, times)
    return [dict(kind="rise_set", classification="rise" if below[j] else "set",
                 body=body, peak_s=float(t), alt_deg=float(alt[i]),
                 az_deg=_optional(az[i]), visible=True)
            for i, (j, t) in enumerate(zip(idx, times)) if start <= t < end]


def _approach(site, grid, body, other, limit, start, end):
    def separation(t):
        return _angle(site.vector(body, t), site.vector(other, t))
    peaks = _minima(separation, grid, separation(grid))
    peaks = peaks[(peaks >= start) & (peaks < end)]
    if not len(peaks):
        return []
    angles = np.degrees(separation(peaks))
    alt, az, clearance = site.horizontal(body, peaks)
    alt2, _, clearance2 = site.horizontal(other, peaks)
    return [dict(kind="approach", body=body, other=other, peak_s=float(t),
                 separation_deg=float(angles[i]), alt_deg=float(alt[i]),
                 az_deg=_optional(az[i]), other_alt_deg=float(alt2[i]),
                 visible=bool(clearance[i]>0 and clearance2[i]>0))
            for i, t in enumerate(peaks) if angles[i] <= limit]


def find_events(eph, start, end, *, lat=0., lon=0., height_m=0., kind="all",
                body="Hagan", other="Gnundeil", max_sep_deg=5., visible_only=False,
                horizon=None):
    """Find events whose peak lies in [start, end), in elapsed SI seconds.

    'all' covers solar and lunar eclipses and moon-moon occultations. For
    'rise_set' pass body. For 'approach' pass body, other and max_sep_deg.
    Disc peaks minimize external limb separation. Contacts are geometric and
    can fall beyond the query; None means truncated by the ephemeris edge.
    Fractions use planar disc intersections. Lunar penumbra_fraction includes
    the umbra. Visibility refers to the target centre, without refraction.
    A narrow terrain notch can still evade the sampled skyline test.
    """
    validate_observer(lat, lon, height_m)
    horizon_deg(0., horizon)
    if kind not in KINDS:
        raise ValueError(f"Expected one of {KINDS}")
    if not (math.isfinite(start) and math.isfinite(end) and
            eph.bounds[0] <= start < end <= eph.bounds[1]):
        raise ValueError("Event interval must be increasing and within ephemeris coverage")
    if kind in ("rise_set", "approach"):
        body = _target(body)
    if kind == "approach":
        other = _target(other)
        if body == other:
            raise ValueError("Need two distinct observing targets")
        if not 0 < max_sep_deg <= 180:
            raise ValueError("max_sep_deg must be in (0, 180]")

    site = _Site(eph, lat, lon, height_m, horizon)
    rows = []
    step = 600. if kind == "rise_set" and np.ndim(horizon) else _STEP
    while start < end:
        stop = min(end, start + 512*sys.DAY)
        # Epoch-aligned grid and guards keep results stable across query splits.
        a, b = math.floor(start/step)-2, math.ceil(stop/step)+2
        grid = np.arange(a, b+1)*step
        grid = np.unique(np.clip(grid, *eph.bounds))
        if kind == "rise_set":
            rows.extend(_rise_set(site, grid, body, start, stop))
        elif kind == "approach":
            rows.extend(_approach(site, grid, body, other, max_sep_deg, start, stop))
        else:
            for mode in ("solar", "lunar", "mutual"):
                if kind not in ("all", mode):
                    continue
                for moon in (_MOONS if mode != "mutual" else [_INNER]):
                    rows.extend(_disc_search(site, grid, mode, moon, start, stop))
        start = stop
    return sorted((r for r in rows if r["visible"] or not visible_only),
                  key=lambda r: r["peak_s"])
