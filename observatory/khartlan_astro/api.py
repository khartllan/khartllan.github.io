"""Public, JSON-ready queries shared by Python clients, the CLI and HTTP."""
from collections.abc import Mapping
import math
from numbers import Real

import numpy as np

from . import __version__, events, sky
from .ephemeris import Ephemeris
from .system import T_KH_ORBIT, T_SOLAR
from .time import Calendar


MAX_TRACK_POINTS = 10_000
MAX_EVENT_SPAN = float(T_KH_ORBIT)
DATE_FIELDS = ("year", "day", "hour", "minute", "second")


def _number(value, name):
    if isinstance(value, bool) or not isinstance(value, Real) or not math.isfinite(value):
        raise ValueError(f"{name} must be a finite number")
    return float(value)


def _observer_info(observer, horizon):
    """Preserve the actual skyline so a static export is reproducible."""
    observer["horizon"] = "horizontal" if horizon is None else "profile"
    if horizon is not None:
        observer["horizon_deg"] = np.asarray(horizon, dtype=float).tolist()
    return observer


class Atlas:
    """One ephemeris and one independent history epoch for a set of queries.

    Times are elapsed SI seconds or mappings with year and optional zero-based
    day, hour, minute, second. Calendar fields measure time since the year's
    start. The continuous mean solar clock is reported separately.
    Single-instant methods also accept the calendar fields as keyword arguments.
    """

    def __init__(self, root=None, *, epoch_year=-30000):
        self.calendar = Calendar(epoch_year=epoch_year)
        self.eph = Ephemeris(root)

    def _instant(self, t=None, **date):
        if isinstance(t, Mapping):
            if date:
                raise ValueError("Supply one date at a time")
            date, t = t, None
        if t is None:
            if "year" not in date or not set(date).issubset(DATE_FIELDS):
                raise ValueError("Supply elapsed seconds or a date with year")
            t = self.calendar.to_seconds(**date)
        elif date:
            raise ValueError("Choose elapsed seconds or a date")
        t = _number(t, "t")
        lo, hi = self.eph.bounds
        if not lo <= t <= hi:
            raise ValueError(f"t outside ephemeris coverage [{lo}, {hi}] seconds")
        return t

    def _interval(self, start, end):
        start, end = self._instant(start), self._instant(end)
        if start >= end:
            raise ValueError("end must follow start")
        return start, end

    def _meta(self, **times):
        return {
            "schema": "khartlan-astro/v1",
            "package_version": __version__,
            "model_id": self.eph.model_id,
            "ephemeris_method": self.eph.method,
            "epoch_year": int(self.calendar.epoch_year),
            "calendar": "reference-orbit/elapsed/v1",
            "year_origin": "provisional",
            "time_unit": "SI second",
            "observation_model": "geometric, no atmosphere, precessing circular moons",
            "ephemeris_role": "daily" if self.eph.method=="daily-lagrange" else "approximate",
            "year_s": float(T_KH_ORBIT),
            "mean_solar_day_s": float(T_SOLAR),
            "coverage_s": list(self.eph.bounds),
            **times,
        }

    def _point(self, t, result, lon=None):
        date = self.calendar.from_seconds(t)
        meta = self._meta(t_s=t, date=date, year_label=self.calendar.label(date["year"]),
                          prime_clock=self.calendar.mean_clock(t))
        if lon is not None:
            meta["local_mean_clock"] = self.calendar.mean_clock(t, lon)
        return {**result, "meta": meta}

    def coverage(self):
        """Available time range and the corresponding history dates, both ends included."""
        lo, hi = self.eph.bounds
        return {**self.eph.coverage(), "meta": self._meta(
            start_date=self.calendar.from_seconds(lo),
            end_date=self.calendar.from_seconds(hi),
            max_track_points=MAX_TRACK_POINTS, max_event_span_s=MAX_EVENT_SPAN,
        )}

    def state_at(self, t=None, **date):
        t = self._instant(t, **date)
        return self._point(t, self.eph.state_at(t))

    def sky_at(self, t=None, *, lat=0., lon=0., height_m=0., vision="기본",
               stars=False, horizon=None, above_only=False, view=None, **date):
        t = self._instant(t, **date)
        if (view is not None or above_only) and not stars:
            raise ValueError("Use stars to request a filtered star catalogue")
        result = sky.sky_at(self.eph, t, lat=lat, lon=lon, height_m=height_m,
                            vision=vision, stars=stars, horizon=horizon,
                            above_only=above_only, view=view)
        _observer_info(result["observer"], horizon)
        if stars:
            result["observer"]["stars_above_only"] = bool(above_only)
            if view is not None:
                result["observer"]["view_deg"] = list(map(float, view))
        return self._point(t, result, lon)

    def insolation(self, t=None, *, lat=0., lon=0., **date):
        t = self._instant(t, **date)
        return self._point(t, sky.insolation(self.eph, t, lat=lat, lon=lon), lon)

    def track(self, start, end, step, body, *, lat=0., lon=0., height_m=0., horizon=None):
        """Sample one body's track, including the endpoint. Step is in SI seconds."""
        start, end = self._interval(start, end)
        step = _number(step, "step")
        if step <= 0 or end - start > (MAX_TRACK_POINTS - 1) * step:
            raise ValueError(f"Use a positive step and at most {MAX_TRACK_POINTS} points")
        result = sky.track(self.eph, start, end, step, body, lat=lat, lon=lon,
                           height_m=height_m, horizon=horizon)
        site = dict(lat=float(lat), lon=float(lon), height_m=float(height_m))
        return {**result, "meta": self._meta(
            start_s=start, end_s=end, step_s=step, observer=_observer_info(site, horizon),
        )}

    def find_events(self, start, end, *, lat=0., lon=0., height_m=0., kind="all",
                    body="Hagan", other="Gnundeil", max_sep_deg=5., visible_only=False,
                    horizon=None, geojson=False):
        """Events with peak in [start, end). GeoJSON points mark the observer."""
        start, end = self._interval(start, end)
        # Elapsed seconds can lose a fraction of a millisecond at late epochs.
        if end - start > MAX_EVENT_SPAN + math.ulp(max(abs(start), abs(end))):
            raise ValueError("Interactive search covers at most one Khartlan year")
        site = dict(lat=_number(lat, "lat"), lon=_number(lon, "lon"),
                    height_m=_number(height_m, "height_m"))
        query = dict(kind=kind, body=body, other=other, max_sep_deg=_number(max_sep_deg, "max_sep_deg"),
                     visible_only=visible_only)
        rows = events.find_events(self.eph, start, end, **site, **query, horizon=horizon)
        records = [dict(row, peak_date=self.calendar.from_seconds(row["peak_s"]))
                   for row in rows]
        meta = self._meta(start_s=start, end_s=end, observer=_observer_info(site, horizon), query=query,
                          count=len(records), interval="start <= peak_s < end")
        if not geojson:
            return {"events": records, "meta": meta}
        meta["geometry_role"] = "observer"
        features = [
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [site["lon"], site["lat"]]},
             "properties": row}
            for row in records
        ]
        return {"type": "FeatureCollection", "features": features, "meta": meta}
