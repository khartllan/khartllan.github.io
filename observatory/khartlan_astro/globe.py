"""Planet-fixed solar eclipse tracks and local climate samples."""
import math
import numpy as np

from . import system as s
from .events import _minima

MOONS = {body['name']: body for body in s.SAT_ELS}


def _axis(eph, t, name):
    """Shadow axis from the star through the moon, in planet-centred metres."""
    moon = s.satellite_positions(t)[name]
    delta = moon + eph.khartlan(t)
    ray = delta / np.linalg.norm(delta, axis=-1, keepdims=True)
    along = -np.sum(moon * ray, axis=-1)
    foot = moon + along[..., None] * ray
    return foot, along, ray


def _impact(eph, t, name):
    foot, along, _ = _axis(eph, t, name)
    # Behind the planet, the line is irrelevant. Retain a continuous
    # minimum in the half of each orbit facing the star.
    distance = np.linalg.norm(foot, axis=-1)
    return np.where(along > 0, distance, 2*MOONS[name]['d'] - distance)


def _edge(eph, peak, name, direction, period):
    near = peak
    far = float(np.clip(peak + direction*period/8, *eph.bounds))
    if _impact(eph, far, name) < s.R_KH:
        return far
    for _ in range(29):
        mid = (near + far)/2
        if _impact(eph, mid, name) <= s.R_KH:
            near = mid
        else:
            far = mid
    return near


def _surface(eph, t, name):
    foot, _, ray = _axis(eph, t, name)
    depth = np.sqrt(np.maximum(0., s.R_KH**2 - np.sum(foot*foot,axis=-1)))
    point = foot - ray * depth[..., None]
    theta = (t % s.T_SID) * (2*math.pi/s.T_SID)
    lon = (np.degrees(np.arctan2(point[...,1],point[...,0]) - theta)+180.) % 360.-180.
    lat = np.degrees(np.arctan2(point[...,2], np.hypot(point[...,0],point[...,1])))
    return np.stack((t, lat, lon),axis=-1)


def central_path(eph, t, moon, direction=0):
    """Closest central passage, or one strictly before/after the given time.

    Returned points are [SI second, latitude, longitude]. This is the
    day-side central line, not the penumbral limits or the path width.
    Search for at most a reference year either way.
    """
    if moon not in MOONS or direction not in (-1,0,1):
        raise ValueError("Invalid moon or direction")
    if not eph.bounds[0] <= t <= eph.bounds[1]:
        raise ValueError("Time outside ephemeris")
    period = 2*math.pi/MOONS[moon]['n']
    start = max(eph.bounds[0], t-(period if direction==1 else s.T_KH_ORBIT))
    end = min(eph.bounds[1], t+(period if direction==-1 else s.T_KH_ORBIT))
    grid = np.linspace(start, end, math.ceil((end-start)*12/period)+1)
    if len(grid)<3:
        return None
    def gap(q):
        return _impact(eph, q, moon)
    peaks = _minima(gap, grid, gap(grid))
    if direction:
        peaks = peaks[(peaks-t)*direction > 1.]
    peaks = peaks[gap(peaks)<s.R_KH]
    if not len(peaks):
        return None
    peak = float(peaks[np.argmin(abs(peaks-t))])
    first, last = (_edge(eph, peak, moon, sign, period) for sign in (-1,1))
    # Concentrate samples at the grazing endpoints, where the intersection
    # speed is highest. Include the exact geocentric closest passage.
    sample = np.linspace(0., math.pi/2, 81)
    times = np.r_[first+(peak-first)*(1-np.cos(sample[:-1])),
                  peak+(last-peak)*np.sin(sample)]
    points = _surface(eph, times, moon)
    # Compare the angular radii on the surface, including lunar parallax.
    foot, along, ray = _axis(eph,peak,moon)
    depth = math.sqrt(max(0.,s.R_KH**2-np.dot(foot,foot)))
    dm = along-depth
    ds = np.linalg.norm(eph.khartlan(peak)+foot-ray*depth)
    return dict(moon=moon, peak_s=peak, start_s=first, end_s=last,
                peak_lat=float(points[80,1]), peak_lon=float(points[80,2]),
                classification='total' if MOONS[moon]['radius']/dm > s.HAGAN_RADIUS/ds else 'annular',
                line=points.tolist())


def query(atlas, op, params):
    if op=='globe' and set(params)=={'lat','lon'}:
        lat,lon=float(params['lat']),float(params['lon'])
        if not (-90<=lat<=90 and -180<=lon<=180):
            raise ValueError("Invalid coordinates")
        return _climate(lat,lon,getattr(atlas, "climate_roots", None))
    if op!='globe' or set(params)-{'t','moon','next'}:
        raise ValueError('Invalid globe query')
    t = float(params.get('t',0.))
    name = params.get('moon','Arshalrik')
    path = central_path(atlas.eph,t,name,int(params.get('next',0)))
    return dict(path=path, model_id=atlas.eph.model_id)


def _climate(lat, lon, climate_roots=None):
    return dict(code=None)
