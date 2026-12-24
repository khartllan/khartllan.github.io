"""Shared wire format for CLI options and HTTP query parameters."""
import json
import math


def _bool(text):
    if text.lower() in ("1", "true"):
        return True
    if text.lower() in ("0", "false"):
        return False
    raise ValueError("Use true, false, 1 or 0")


def _horizon(text):
    pairs = json.loads(text)
    if type(pairs) in (float, int) and math.isfinite(pairs):
        return float(pairs)
    if not isinstance(pairs, list) or not pairs or not all(
        isinstance(pair, list) and len(pair) == 2 and all(
            type(n) in (int, float) and math.isfinite(n) for n in pair
        ) for pair in pairs
    ):
        raise ValueError("horizon requires a JSON list of [azimuth, altitude] degree pairs")
    return pairs


def _view(text):
    values = tuple(float(part) for part in text.split(","))
    if len(values) != 4 or not all(map(math.isfinite, values)):
        raise ValueError("view expects alt,az,width,height in degrees")
    return values


_SITE = {"lat": float, "lon": float, "height_m": float, "horizon": _horizon}
_DATE = {"year": int, "day": int, "hour": int, "minute": int, "second": float}
_INSTANT = {"t": float, **_DATE}
_RANGE = {"start": float, "end": float, **{
    f"{edge}_{field}": convert for edge in ("start", "end") for field, convert in _DATE.items()
}}
QUERIES = {
    "coverage": {},
    "state": _INSTANT,
    "sky": {**_INSTANT, **_SITE, "vision": str, "stars": _bool,
            "above_only": _bool, "view": _view},
    "insolation": {**_INSTANT, "lat": float, "lon": float},
    "track": {**_RANGE, **_SITE, "step": float, "body": str},
    "events": {**_RANGE, **_SITE, "kind": str, "body": str, "other": str,
               "max_sep_deg": float, "visible_only": _bool, "geojson": _bool},
}


def query(atlas, operation, raw):
    """Accept string values only. Never take paths or executable names from HTTP."""
    fields = QUERIES[operation]
    args = {}
    for key, text in raw.items():
        if key not in fields:
            raise ValueError(f"Unknown parameter {key}")
        try:
            val = fields[key](text)
            if (isinstance(val, float) and not math.isfinite(val)) or val == "":
                raise ValueError
        except (ValueError, OverflowError, RecursionError) as exc:
            raise ValueError(f"Invalid {key}") from exc
        args[key] = val
    if operation in ("events", "track"):
        for edge in ("start", "end"):
            date = {name: args.pop(f"{edge}_{name}") for name in _DATE
                    if f"{edge}_{name}" in args}
            if date and edge not in args and "year" in date:
                args[edge] = date
            elif date or edge not in args:
                raise ValueError(f"Specify either {edge} seconds or {edge}_year with date fields")
        if operation == "track" and not {"step", "body"}.issubset(args):
            raise ValueError("Track requires step and body")
    methods = {"coverage": atlas.coverage, "state": atlas.state_at, "sky": atlas.sky_at,
               "insolation": atlas.insolation, "track": atlas.track, "events": atlas.find_events}
    return methods[operation](**args)


def encode(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            + "\n").encode("utf-8")
