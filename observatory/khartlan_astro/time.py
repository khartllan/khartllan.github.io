"""Signed imperial reference years, distinct from the unassigned civil calendar."""
from __future__ import annotations
from dataclasses import dataclass
from numbers import Integral, Real
import math
from .system import T_KH_ORBIT, T_SOLAR, KH_HOUR

PERIOD = float(T_KH_ORBIT)
SOL = float(T_SOLAR)


def _int(x):
    if not isinstance(x, Integral) or isinstance(x, bool):
        raise ValueError("Expected an integer")
    return int(x)


def _real(x):
    if not isinstance(x, Real) or isinstance(x, bool) or not math.isfinite(x):
        raise ValueError("Expected a finite number")
    return float(x)


def _split(s, tolerance):
    # Snap exact clock boundaries perturbed by a floating point conversion.
    q = s / (SOL/86400.)
    if abs(q-round(q))*(SOL/86400.) <= tolerance:
        q = round(q)
    d, rem = divmod(q,86400)
    hour, rem = divmod(rem,3600)
    minute, second = divmod(rem,60)
    return dict(day=int(d),hour=int(hour),minute=int(minute),second=float(second))


@dataclass(frozen=True)
class Calendar:
    """Each year is a fixed reference orbit. Day and clock count from its start.

    For the continuous mean solar clock that does not reset at an orbital
    boundary use mean_clock(). Year zero is always valid.
    """
    epoch_year: int = -30000

    def __post_init__(self):
        _int(self.epoch_year)

    @staticmethod
    def label(year):
        y = _int(year)
        return "제국 원년" if not y else f"{'제전' if y<0 else '제후'} {abs(y):,}년"

    def to_seconds(self, year, day=0, hour=0, minute=0, second=0):
        y, d, h, m = map(_int, (year, day, hour, minute))
        s = _real(second)
        if not (0 <= d <= 400 and 0 <= h < 24 and 0 <= m < 60 and 0 <= s < 60):
            raise ValueError("Invalid day or clock fields")
        offset = d*SOL + (h*3600 + m*60 + s)*(SOL/86400)
        if offset >= PERIOD:
            raise ValueError("Date exceeds the last fractional day of a reference year")
        return (y-self.epoch_year)*PERIOD + offset

    def from_seconds(self, t):
        t = _real(t)
        n = math.floor(t/PERIOD)
        if t >= (n+1)*PERIOD:
            n += 1
        elif t < n*PERIOD:
            n -= 1
        return dict(year=self.epoch_year+n, **_split(t-n*PERIOD, max(math.ulp(t),1e-8)))

    @staticmethod
    def mean_clock(t, lon=0.):
        """Continuous mean-solar time and prime-meridian day adjusted for longitude."""
        t, lon = _real(t), _real(lon)
        if not -180 <= lon <= 180:
            raise ValueError("Longitude out of range")
        return _split(t+SOL*lon/360., max(math.ulp(t),1e-8))

    @staticmethod
    def solar_seconds(day, hour=0, minute=0, second=0, lon=0.):
        """Inverse of mean_clock, including the original notebook's elapsed day."""
        if not (0 <= _int(hour)<24 and 0 <= _int(minute)<60 and 0 <= _real(second)<60
                and -180 <= _real(lon) <= 180):
            raise ValueError("Invalid clock fields or longitude")
        return _int(day)*SOL+(hour+minute/60+second/3600)*float(KH_HOUR)-SOL*lon/360
