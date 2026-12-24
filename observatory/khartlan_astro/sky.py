"""Geometric observations. Inputs use SI seconds and east-positive degrees.

Positions are instantaneous in the inertial axes fixed by the unified model.
A visible centre is above the supplied skyline, independent of atmosphere,
daylight, angular extent, other bodies, or an observer's actual eyesight.
"""
from functools import lru_cache
import math

import numpy as np

from . import system as sys
from .radiation import insolation  # public re-export


def validate_observer(lat, lon, height_m):
    if not math.isfinite(lat) or not -90 <= lat <= 90:
        raise ValueError("Latitude must be in [-90, 90] degrees")
    if not math.isfinite(lon) or not -180 <= lon <= 180:
        raise ValueError("Longitude must be in [-180, 180] degrees")
    if not 0 < sys.R_KH + height_m < min(s["d"] - s["radius"] for s in sys.SAT_ELS):
        raise ValueError("Observer must be above the centre and below the inner moon")


def observer_basis(lat, lon, t):
    """Unit up/east/north vectors, with the coordinate meridian fixed at poles."""
    phi = np.deg2rad(lat)
    theta = np.remainder(np.asarray(t, dtype=float), sys.T_SID) * (2*np.pi/sys.T_SID) + np.deg2rad(lon)
    c, s = np.cos(theta), np.sin(theta)
    up = np.stack([np.cos(phi)*c, np.cos(phi)*s, np.full_like(s, np.sin(phi))], axis=-1)
    east = np.stack([-s, c, np.zeros_like(s)], axis=-1)
    return up, east, np.cross(up, east)


def horizon_deg(az, horizon=None):
    """Piecewise-linear skyline from (azimuth, altitude) pairs in degrees.

    Profiles wrap at north. Default is the horizontal plane even on a peak.
    A flat angular threshold may also be given as a single number.
    """
    angles = np.asarray(az, dtype=float)
    if horizon is None:
        return np.zeros_like(angles)
    mask = np.asarray(horizon, dtype=float)
    if not np.isfinite(mask).all():
        raise ValueError("Horizon must be finite")
    if mask.ndim == 0 and abs(mask) <= 90:
        return np.full_like(angles, mask)
    if mask.ndim != 2 or mask.shape[1] != 2 or not len(mask) or np.any(np.abs(mask[:, 1]) > 90):
        raise ValueError("Expected horizon [(azimuth_deg, altitude_deg), ...]")
    bearings = mask[:, 0] % 360
    if np.unique(bearings).size != len(mask):
        raise ValueError("Duplicate horizon directions")
    return np.interp(angles, bearings, mask[:, 1], period=360.)


def terrain_horizon(elevation_m, *, lat, lon, height_m, az_step_deg=2.,
                    distance_step_m=500., max_distance_m=250000.):
    """Sample a geometric skyline over a spherical elevation grid.

    elevation_m(lon_deg, lat_deg) takes flat arrays and returns aligned
    *surface* heights in metres, including water levels. height_m is the
    observer's elevation above the reference sphere, including eye height.
    All ray distances are arc lengths on that sphere. The result feeds
    horizon= directly. It can include negative angles for a high observer.

    Choose distances large enough to include all relevant peaks. Features
    between rays or beyond the last sample are not modelled. No refraction.
    """
    validate_observer(lat, lon, height_m)
    if (not 0 < az_step_deg <= 360 or not 0 < distance_step_m < math.inf
            or not 0 < max_distance_m < np.pi*sys.R_KH):
        raise ValueError("Expected positive sampling steps and a range below half a circumference")
    na, nd = 360./az_step_deg, max_distance_m/distance_step_m
    if max(na, nd) > 2_000_000 or math.ceil(na)*math.ceil(nd) > 2_000_000:
        raise ValueError("Skyline exceeds two million points. Increase spacing or reduce range")
    az = np.arange(math.ceil(na)) * az_step_deg
    arc = np.minimum(np.arange(1, math.ceil(nd)+1)*distance_step_m, max_distance_m)
    delta = arc / sys.R_KH
    up, east, north = observer_basis(lat, lon, 0.)
    bearing = np.radians(az[:, None])
    tangent = np.cos(bearing)*north + np.sin(bearing)*east
    # A great circle from the observer in the tangent direction. This also
    # preserves the chosen meridian at either pole.
    directions = (np.cos(delta[:, None])*up
                  + np.sin(delta[:, None])*tangent[:, None, :])
    x, y, z = directions.reshape(-1, 3).T
    lons = np.degrees(np.arctan2(y, x))
    lats = np.degrees(np.arctan2(z, np.hypot(x, y)))
    surface = np.asarray(elevation_m(lons, lats), dtype=float)
    if surface.shape != lons.shape or not np.isfinite(surface).all() or np.any(surface <= -sys.R_KH):
        raise ValueError("Surface callback must return matching finite elevations in metres")
    height = surface.reshape(az.size, -1)
    # Relative to the local horizontal, accounting for curvature even at
    # short distances without subtracting two planet-sized coordinates.
    vertical = height - height_m - (sys.R_KH+height)*2*np.sin(delta/2)**2
    horizontal = (sys.R_KH+height)*np.sin(delta)
    angles = np.degrees(np.arctan2(vertical, horizontal)).max(axis=1)
    return np.column_stack((az, angles)).tolist()


def _dot(a, b):
    return np.sum(a*b, axis=-1)


def _norm(v):
    return np.linalg.norm(v, axis=-1)


def _unit(v):
    return v / _norm(v)[..., None]


def _angle(a, b):
    return np.degrees(np.arctan2(_norm(np.cross(a, b)), _dot(a, b)))


def _bearing(y, x):
    # A negative angle of less than half an ULP can round up to 360.
    degrees = np.degrees(np.arctan2(y, x)) % 360.
    return np.where(degrees == 360., 0., degrees)


def vecs_to_altaz(vecs, up, east, north):
    """Vectorized altitude and azimuth. Undefined azimuth is NaN internally."""
    n, e = _dot(vecs, north), _dot(vecs, east)
    proj = np.hypot(n, e)
    alt = np.degrees(np.arctan2(_dot(vecs, up), proj))
    az = _bearing(e, n)
    return alt, np.where(proj <= 1e-13*_norm(vecs), np.nan, az)


def _number(x):
    return float(x) if np.isfinite(x) else None


def vec_to_altaz(vec, up, east, north):
    """Altitude and clockwise azimuth from north, both in degrees."""
    alt, az = vecs_to_altaz(vec, up, east, north)
    return float(alt), _number(az)


def gnomonic_project_vec(alt, az, cen_alt, cen_az, fov_x, fov_y):
    """Camera coordinates in half-frame units and a front-facing mask."""
    if not (0 < fov_x < 180 and 0 < fov_y < 180):
        raise ValueError("Each field of view must be between 0 and 180 degrees")
    a, z = np.radians(alt), np.radians(az) - np.radians(cen_az)
    ca = np.radians(cen_alt)
    x = np.cos(a)*np.sin(z)
    y = np.cos(ca)*np.sin(a) - np.sin(ca)*np.cos(a)*np.cos(z)
    depth = np.sin(ca)*np.sin(a) + np.cos(ca)*np.cos(a)*np.cos(z)
    front = depth > 1e-12
    denom = np.where(front, depth, 1.)
    return x/denom/np.tan(np.radians(fov_x/2)), y/denom/np.tan(np.radians(fov_y/2)), front


def gnomonic_project(alt, az, cen_alt, cen_az, fov_x, fov_y):
    """Scalar version. Azimuth can be None at the zenith or nadir."""
    x, y, front = gnomonic_project_vec(alt, 0 if az is None else az, cen_alt, cen_az, fov_x, fov_y)
    return (float(x), float(y)) if front else None


@lru_cache(maxsize=1)
def _catalog():
    # Keep the actual archived star order as permanent IDs. No reseeding.
    with np.load(sys.DATA_DIR / "star_catalog.npz", allow_pickle=False) as cat:
        pos = (cat["pos"] - sys.HAGAN_POS_GAL) * sys.LY
        vel = cat["vel"] - cat["hagan_vel"]
        return pos, vel, cat["mag"], cat["color"]


def star_dir_gal_at(t):
    """Hagan-centric Galactic directions for the full catalogue, shape (N,3)."""
    if not math.isfinite(t):
        raise ValueError("Time must be finite")
    pos, vel, _, _ = _catalog()
    return _unit(pos + vel*t)


def _radec(vec):
    x, y, z = np.moveaxis(vec, -1, 0)
    proj = np.hypot(x, y)
    ra = np.where(proj > 1e-13*_norm(vec), _bearing(y, x), np.nan)
    return ra, np.degrees(np.arctan2(z, proj))


def _vision_limit(vision):
    if vision not in sys.VISION_LIMITS:
        raise ValueError("Unknown vision profile. Choose " + ", ".join(sys.VISION_LIMITS))
    return sys.VISION_LIMITS[vision]


def stars_at(t, *, lat=0., lon=0., vision="기본", horizon=None, above_only=False, view=None):
    """Return a JSON-ready sky catalogue including below-horizon stars by default.

    IDs are zero-based archive indices. Magnitudes remain the catalogue values.
    Optional view is (centre altitude, centre azimuth, width, height) in degrees.
    """
    validate_observer(lat, lon, 0.)
    _, _, mag, color = _catalog()
    ids = np.flatnonzero(mag <= _vision_limit(vision))
    vectors = star_dir_gal_at(t)[ids] @ sys.GAL_TO_ECL.T
    alt, az = vecs_to_altaz(vectors, *observer_basis(lat, lon, t))
    above = alt > horizon_deg(np.nan_to_num(az), horizon)
    ra, dec = _radec(vectors)
    keep = above.copy() if above_only else np.ones(len(ids), dtype=bool)
    if view is not None:
        if len(view) != 4 or not np.all(np.isfinite(view)) or not -90 <= view[0] <= 90:
            raise ValueError("Expected (centre altitude, centre azimuth, width, height)")
        x, y, front = gnomonic_project_vec(alt, np.nan_to_num(az), *view)
        keep &= front & (np.abs(x) <= 1.) & (np.abs(y) <= 1.)
    rows = []
    limit = 90. - abs(lat)
    for j in np.flatnonzero(keep):
        i = ids[j]
        pole_dec = dec[j] if lat >= 0 else -dec[j]
        row = dict(id=int(i), mag=float(mag[i]), color=str(color[i]),
                   ra_deg=_number(ra[j]), dec_deg=float(dec[j]),
                   alt_deg=float(alt[j]), az_deg=_number(az[j]),
                   above_horizon=bool(above[j]), circumpolar=bool(pole_dec > limit),
                   never_rises=bool(pole_dec < -limit))
        if view is not None:
            row.update(x=float(x[j]), y=float(y[j]))
        rows.append(row)
    return rows


_SATS = {s["name"]: s for s in sys.SAT_ELS}
_ELEMENTS = {el["name"]: el for el in sys.ORBITAL_ELEMENTS if el["name"] != "Khartlan"}
_NAMES = {name.casefold(): name for name in ("Hagan", *_SATS, *_ELEMENTS)}


def _body_fields(name, pos, moons, basis, height_m, horizon):
    """Scalar or vectorized topocentric observables in a single frame."""
    up, east, north = basis
    observer = (sys.R_KH + height_m)*up
    sun = pos["Hagan"] - pos["Khartlan"]
    if name in _SATS:
        body = moons[name]
        radius = _SATS[name]["radius"]
    else:
        body = pos[name] - pos["Khartlan"]
        radius = sys.HAGAN_RADIUS if name == "Hagan" else sys.P_RADIUS[name]
    sight = body - observer
    distance = _norm(sight)
    alt, az = vecs_to_altaz(sight, *basis)
    ra, dec = _radec(sight)
    skyline = horizon_deg(np.nan_to_num(az), horizon)
    result = dict(alt_deg=alt, az_deg=az, ra_deg=ra, dec_deg=dec,
                  distance_m=distance, distance_au=distance/sys.AU,
                  angular_diameter_deg=2*np.degrees(np.arcsin(radius/distance)),
                  horizon_deg=skyline, above_horizon=alt > skyline)
    if name == "Hagan":
        return result, sight

    toward_light = sun - body
    phase = _angle(-sight, toward_light)
    illum = (1.+np.cos(np.radians(phase)))/2
    result.update(illuminated_fraction=illum, phase_angle_deg=phase)
    if name in _SATS:
        # Position angle of the bright side in a local upright camera.
        # 0 points up, 90 towards increasing azimuth. Singular at poles
        # of the local frame and for perfectly aligned projected centres.
        unit = _unit(sight)
        right = np.cross(unit, up)
        tangent_up = np.cross(right, unit)
        x, y = _dot(toward_light, right), _dot(toward_light, tangent_up)
        defined = np.hypot(x, y) > 1e-13*_norm(toward_light)
        limb = np.where(defined, _bearing(x, y), np.nan)
        # Shadow at the centre of the satellite. Extended-disk events use
        # the separate contact solver, including first and last contacts.
        separation = _angle(-body, toward_light)
        kh_radius = np.degrees(np.arcsin(sys.R_KH / _norm(body)))
        sun_radius = np.degrees(np.arcsin(sys.HAGAN_RADIUS / _norm(toward_light)))
        result.update(bright_limb_deg=limb,
                      waxing=np.cross(sun, body)[..., 2] > 0.,
                      in_shadow=separation < kh_radius - sun_radius,
                      center_in_penumbra=(separation >= kh_radius - sun_radius)
                                         & (separation < kh_radius + sun_radius))
    elif _ELEMENTS[name]["kind"] == "planet":
        # Same relative flux scale as the desktop app: 1000 km reference
        # radius, albedo 0.3, unit phase and both distances equal to 1 AU.
        flux_ratio = (radius/1e6)**2 * illum * (sys.AU**2/(_norm(toward_light)*distance))**2
        result["relative_mag"] = -2.5*np.log10(flux_ratio + 1e-30)
    return result, sight


def _scalar(value):
    if isinstance(value, (bool, np.bool_)):
        return bool(value)
    return _number(value)


def sky_at(eph, t, *, lat=0., lon=0., height_m=0., vision="기본", stars=False,
           horizon=None, above_only=False, view=None):
    """Observe one instant from a surface site.

    Stars use catalogue magnitudes (optional view and above_only apply only
    to stars). A moon's illuminated_fraction gives phase before shadowing.
    Twilight uses geometric solar centre thresholds of 0, -6, -12, -18°.
    """
    validate_observer(lat, lon, height_m)
    limit = _vision_limit(vision)
    t = float(t)
    if not math.isfinite(t):
        raise ValueError("Time must be finite")
    pos = eph.positions(t)
    moons = sys.satellite_positions(t)
    basis = observer_basis(lat, lon, t)
    rows, vectors = {}, {}
    for name in _NAMES.values():
        fields, vectors[name] = _body_fields(name, pos, moons, basis, height_m, horizon)
        color = _SATS[name]["color"] if name in _SATS else sys.P_COLOR[name]
        rows[name] = dict(name=name, color=color, **{k: _scalar(v) for k, v in fields.items()})
    primary, secondary = _SATS
    sep = float(_angle(vectors[primary], vectors[secondary]))
    overlap = sep < (rows[primary]["angular_diameter_deg"] + rows[secondary]["angular_diameter_deg"])/2
    for name in _SATS:
        rows[name]["mutual_occ"] = overlap
        solar_sep = float(_angle(vectors["Hagan"], vectors[name]))
        rows[name]["sun_overlap"] = solar_sep < (
            rows["Hagan"]["angular_diameter_deg"] + rows[name]["angular_diameter_deg"]
        ) / 2
    alt = rows["Hagan"]["alt_deg"]
    twilight = ("day" if alt > 0 else "civil" if alt > -6 else
                "nautical" if alt > -12 else "astronomical" if alt > -18 else "night")
    rows["Hagan"].update(is_day=alt > 0, twilight=twilight)
    result = dict(
        t_s=t, observer=dict(lat_deg=float(lat), lon_deg=float(lon), height_m=float(height_m),
                             vision=vision, limiting_mag=float(limit),
                             horizon="horizontal" if horizon is None else "profile"),
        hagan=rows["Hagan"], satellites=[rows[name] for name in _SATS],
        planets=[rows[name] for name, el in _ELEMENTS.items() if el["kind"] == "planet"],
        comets=[rows[name] for name, el in _ELEMENTS.items() if el["kind"] == "comet"],
        moon_separation_deg=sep,
        foreground_moon=min(_SATS, key=lambda n: rows[n]["distance_m"]) if overlap else None,
    )
    if stars:
        result["stars"] = stars_at(t, lat=lat, lon=lon, vision=vision, horizon=horizon,
                                   above_only=above_only, view=view)
    return result


def _crossings(t, value, rising, upper=None):
    """Linear estimates of directed zero crossings, optionally on the upper meridian."""
    y = value if rising else -value
    idx = np.flatnonzero((y[:-1] <= 0) & (y[1:] > 0))
    f = -y[idx] / (y[idx+1] - y[idx])
    times = t[idx] + f*(t[idx+1] - t[idx])
    if upper is not None:
        times = times[upper[idx] + f*(upper[idx+1]-upper[idx]) > 0]
    return times.tolist()


def track(eph, start, end, step, body, *, lat=0., lon=0., height_m=0., horizon=None):
    """Geometric track in SI seconds, including both endpoints.

    Rise, set and upper transits are sample-based estimates. Finer events can
    be missed if the step is large. The visible fraction is time-weighted.
    """
    validate_observer(lat, lon, height_m)
    if not isinstance(body, str) or body.casefold() not in _NAMES:
        raise ValueError("Body must be one of " + ", ".join(_NAMES.values()))
    name = _NAMES[body.casefold()]
    start, end, step = float(start), float(end), float(step)
    if not all(map(math.isfinite, (start, end, step))) or step <= 0 or end < start:
        raise ValueError("Expected finite times with start <= end and step > 0")
    if (end - start) / step > 99999:
        raise ValueError("Track exceeds 100000 samples. Use a larger step or shorter interval")
    t = start + np.arange(math.ceil((end - start)/step))*step
    t = np.append(t[t < end], end)
    if np.any(np.diff(t) <= 0):
        raise ValueError("Step is below numerical resolution at these dates")
    basis = observer_basis(lat, lon, t)
    pos = eph.positions(t)
    moons = sys.satellite_positions(t) if name in _SATS else {}
    fields, sight = _body_fields(name, pos, moons, basis, height_m, horizon)
    y = fields["alt_deg"] - fields["horizon_deg"]
    above = y > 0
    fractions = above[:-1].astype(float)
    crossing = above[:-1] != above[1:]
    fractions[crossing] = np.maximum(y[:-1], y[1:])[crossing] / np.abs(np.diff(y)[crossing])
    visible = np.dot(fractions, np.diff(t))/(end-start) if end > start else above[0]

    up, east, north = basis
    phi = math.radians(lat)
    upper = _dot(sight, math.cos(phi)*up - math.sin(phi)*north)
    eastward = _dot(sight, east)
    # The inner satellite can cross the meridian in the reverse direction.
    transits = sorted(_crossings(t, eastward, True, upper)
                      + _crossings(t, eastward, False, upper))
    samples = [dict(t_s=float(ts), **{k: _scalar(v[i]) for k, v in fields.items()})
               for i, ts in enumerate(t)]
    return dict(body=name, samples=samples, visible_fraction=float(visible),
                rise_s=_crossings(t, y, True), set_s=_crossings(t, y, False),
                upper_transit_s=transits, step_s=step, timing="sampled_linear_center")
