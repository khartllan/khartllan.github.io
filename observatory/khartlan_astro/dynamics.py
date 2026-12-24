"""Geometry for the orbit viewer and sampled diagnostics for the observatory."""
from math import pi, cos, sin, radians, degrees
import numpy as np

from . import sky, radiation, system as s

_MASS = s.initial_states()[-1]
_MU = {name: s.G * (_MASS[0] + _MASS[i]) for i, name in enumerate(s.NAMES) if i}
_MAX_POINTS = 401


def _norm(vector):
    return np.linalg.norm(vector, axis=-1)


def _fit(r, v, mu):
    """Fit each instantaneous state in its own moving orbital plane."""
    h = np.cross(r, v)
    normal = h / _norm(h)[..., None]
    d = _norm(r)
    evec = np.cross(v, h) / mu - r / d[..., None]
    e = _norm(evec)
    a = 1 / (2/d - (v*v).sum(axis=-1)/mu)
    if np.any(a <= 0) or np.any(e >= 1):
        raise ValueError("The supplied state is not elliptic")
    x = np.divide(evec, e[..., None], out=r/d[..., None], where=e[..., None] > 1.e-10)
    y = np.cross(normal, x)
    return dict(e=e, a=a, x=x, y=y,
                angle=np.degrees(np.arctan2(x[..., 1], x[..., 0])) % 360.,
                inclination=np.degrees(np.arctan2(_norm(normal[..., :2]), normal[..., 2])),
                period=2*pi*np.sqrt(a**3/mu))


def _figure(name, kind, radius, color, mass, position, speed, orbit=None):
    row = dict(name=name, kind=kind, radius=radius, color=color, mass=mass,
               position=position, speed=speed)
    if orbit is not None:
        row.update({k: np.asarray(val).tolist() for k, val in orbit.items()})
    return row


def orbits(atlas, t, trail=False):
    """Return SI vectors in the stellar frame and the planet-centred moon frame."""
    state = atlas.state_at(t)
    bodies = [_figure('Hagan', 'star', s.HAGAN_RADIUS, s.P_COLOR['Hagan'],
                      s.M_STAR, [0., 0., 0.], 0.)]
    for i, item in enumerate(s.ORBITAL_ELEMENTS, start=1):
        name = item['name']
        b = state['bodies'][name]
        p = b['position_m']
        v = np.asarray(b['velocity_m_s'])
        orbit = _fit(np.asarray(p), v, _MU[name])
        bodies.append(_figure(name, item['kind'], item['radius'], item['color'],
                              _MASS[i], p, float(_norm(v)), orbit))
    moons = []
    positions = s.satellite_positions(t)
    for sat in s.SAT_ELS:
        name = sat['name']
        angle = sat['node0'] + sat['node_dot']*t
        inc = radians(sat['incl'])
        x = [cos(angle), sin(angle), 0]
        y = [-sin(angle)*cos(inc), cos(angle)*cos(inc), sin(inc)]
        orbit = dict(a=sat['d'], e=0., inclination=abs(degrees(inc)), x=x, y=y,
                     period=2*pi/sat['n'])
        moons.append(_figure(name, 'moon', sat['radius'], sat['color'], sat['mass'],
                             positions[name].tolist(), sat['n']*sat['d'], orbit))
    if trail:
        # The fading trails use actual past samples, not the fitted curves.
        for rows, sample in ((bodies[1:], atlas.eph.positions), (moons, s.satellite_positions)):
            durations = np.minimum([row['period']*.2 for row in rows], t-atlas.eph.bounds[0])
            ts = t - durations[:, None]*np.linspace(1., 0., 41)
            tracks = sample(ts)
            for i, row in enumerate(rows):
                row['trail'] = tracks[row['name']][i].tolist()
    return dict(t_s=t, bodies=bodies, moons=moons, au=s.AU, habitable=[s.gold_min, s.gold_max],
                meta=state['meta'])


def _elements(atlas, body, times):
    if body not in _MU:
        raise ValueError("Unknown planet or comet")
    # Same centred and one-sided differences as Ephemeris.state_at, in a
    # single ordered read across all the daily chunks.
    a, b = atlas.eph.bounds
    step = min(60., (b-a)/2)
    direction = np.where(times-step < a, 0, np.where(times+step > b, 2, 1))
    ts = times[:, None] + (np.arange(3)-direction[:, None])*step
    positions = atlas.eph.positions(ts)[body]
    v = (np.asarray([[-3,4,-1],[-1,0,1],[1,-4,3]])[direction,:,None]*positions).sum(axis=1)/(2*step)
    r = positions[np.arange(len(ts)), direction]
    fit = _fit(r, v, _MU[body])
    e = fit['e']
    major = fit['a']/s.AU
    return dict(e=e.tolist(), inclination=fit['inclination'].tolist(),
                longitude=[float(x) if y > 1.e-10 else None for x,y in zip(fit['angle'], e)],
                semimajor=major.tolist(), period=(fit['period']/s.T_SOLAR).tolist(),
                near=(major*(1-e)).tolist(), far=(major*(1+e)).tolist())


def _sunlight(atlas, times, lat):
    if not -90 <= lat <= 90 or times[-1]+s.T_KH_ORBIT > atlas.eph.bounds[1]+.001:
        raise ValueError("Need complete reference years and a valid latitude")
    # Midpoint quadrature over each sampled reference year.
    ts = times[:, None] + (np.arange(36)+.5)*(s.T_KH_ORBIT/36.)
    flux = radiation._rotation(atlas.eph, ts, lat)[-1]
    return dict(mean=flux.mean(axis=1).tolist(), low=flux.min(axis=1).tolist(),
                high=flux.max(axis=1).tolist())


def _stars(times, ids):
    pos, vel, mag, _ = sky._catalog()
    if not 1 <= len(ids) <= 6 or not all(0 <= i < len(mag) for i in ids):
        raise ValueError("Select 1 to 6 catalogue stars")
    vectors = pos[ids] + vel[ids]*times[:, None, None]
    directions = vectors/_norm(vectors)[..., None]
    def angle(a, b):
        return np.degrees(np.arctan2(_norm(np.cross(a,b)), (a*b).sum(axis=-1)))
    motion = angle(directions, directions[:1])
    separation = angle(directions, directions[:, :1])
    return dict(stars=[dict(id=i, mag=float(mag[i]), motion=motion[:, j].tolist(),
                            separation=separation[:, j].tolist()) for j,i in enumerate(ids)])


def trends(atlas, start, end, count=201, topic='orbit', body='Khartlan', lat=0., stars=(24684,)):
    """Evenly distributed integer reference years, with both bounds included."""
    if not 2 <= count <= _MAX_POINTS or not start < end:
        raise ValueError("Expected 2 to 401 points in an increasing year range")
    t0, t1 = atlas.calendar.to_seconds(start), atlas.calendar.to_seconds(end)
    if not atlas.eph.bounds[0] <= t0 < t1 <= atlas.eph.bounds[1]:
        raise ValueError("Years outside coverage")
    years = np.rint(np.linspace(start, end, min(end-start+1,count))).astype(int)
    times = (years-atlas.calendar.epoch_year)*s.T_KH_ORBIT
    if topic == 'orbit':
        values = _elements(atlas,body,times)
    elif topic == 'sun':
        values = _sunlight(atlas,times,lat)
    elif topic == 'star':
        values = _stars(times,list(stars))
    else:
        raise ValueError("Unknown trend")
    return dict(topic=topic, years=years.tolist(), values=values, meta=atlas.coverage()['meta'])


def query(atlas, op, params):
    p = dict(params)
    if op == 'orbits' and 't' in p and set(p) <= {'t','trail'}:
        return orbits(atlas, float(p['t']), p.get('trail') in ('1','true'))
    if (op == 'trends' and {'start','end'} <= set(p)
            and set(p) <= {'start','end','count','topic','body','lat','stars'}):
        return trends(atlas, int(p['start']), int(p['end']), int(p.get('count','201')),
                      p.get('topic','orbit'), p.get('body','Khartlan'), float(p.get('lat','0')),
                      [int(x) for x in p.get('stars','24684').split(',')])
    raise ValueError("Invalid dynamics query")
