"""Notebook diagnostics. Output arrays use the original inertial coordinate axes."""
import math
import numpy as np
from . import system as s


def system_summary():
    """Frozen system parameters, including the notebook's luminosity-only estimate."""
    names, _, _, mass = s.initial_states()
    return dict(names=names, masses_kg=dict(zip(names,mass.tolist())),
                luminosity_w=float(s.L_hagan),
                estimated_habitable_au=[float(s.gold_min/s.AU),float(s.gold_max/s.AU)],
                reference_perihelion_au=float(s.D01/s.AU),
                reference_aphelion_au=float(s.A_KH*(1+s.E_KH)/s.AU),
                reference_orbit_s=float(s.T_KH_ORBIT),sidereal_day_s=s.T_SID,
                mean_solar_day_s=float(s.T_SOLAR))


def orbital_elements(eph, t, body="Khartlan"):
    """Instantaneous two-body approximation to a sampled, perturbed orbit.

    The velocity is a derivative of the selected table. For long-term studies
    use the daily table. Periapsis longitude here is the *projected* direction
    in the original xy plane, and ill-conditioned for nearly circular orbits.
    """
    names, _, _, mass = s.initial_states()
    if body not in names[1:]:
        raise ValueError('Choose a planet or comet from this model')
    state=eph.state_at(t)['bodies'][body]
    r=np.array(state['position_m'])
    v=np.array(state['velocity_m_s'])
    mu=s.G*(mass[0]+mass[names.index(body)])
    h=np.cross(r,v)
    distance=np.linalg.norm(r)
    ev=np.cross(v,h)/mu-r/distance
    e=np.linalg.norm(ev)
    a=1./(2./distance-np.dot(v,v)/mu)
    if not a>0 or not 0<=e<1:
        raise ValueError('Expected an elliptic orbit')
    angle=math.degrees(math.atan2(ev[1],ev[0]))%360 if np.hypot(*ev[:2])>1.e-10 else None
    return dict(t_s=float(t),body=body,method=eph.method,distance_m=float(distance),
                semimajor_axis_m=float(a), eccentricity=float(e), eccentricity_vector=ev.tolist(),
                inclination_deg=math.degrees(math.atan2(np.hypot(*h[:2]),h[2])),
                perihelion_longitude_deg=angle, perihelion_m=float(a*(1-e)),
                aphelion_m=float(a*(1+e)), period_s=2*math.pi*math.sqrt(a**3/mu))


def apsides(eph, start, end, body="Khartlan"):
    """Refine radial extrema in [start,end) except at the table's outer limits."""
    if body not in s.NAMES[1:] or not eph.bounds[0]<=start<end<=eph.bounds[1]:
        raise ValueError('Expected a planet or comet and an interval within coverage')
    step=4*s.DAY
    if end-start>100000*step:
        raise ValueError('Split long searches into blocks of at most 400000 Earth days')
    def distance(ts):
        p=eph.khartlan(ts) if body=='Khartlan' else eph.positions(ts)[body]
        return np.linalg.norm(p,axis=-1)
    t=np.arange(math.floor(start/step)-1, math.ceil(end/step)+2)*step
    t=np.unique(np.clip(t,*eph.bounds))
    d=distance(t)
    rows=[]
    for sign,kind in ((1,'perihelion'),(-1,'aphelion')):
        x=d*sign
        idx=np.flatnonzero((x[1:-1]<=x[:-2]) & (x[1:-1]<x[2:]))+1
        if not len(idx):
            continue
        lo,hi=t[idx-1],t[idx+1]
        for _ in range(42):
            a=lo+(hi-lo)/3
            b=hi-(hi-lo)/3
            left=distance(a)*sign<distance(b)*sign
            lo,hi=np.where(left,lo,a),np.where(left,b,hi)
        peaks=(lo+hi)/2
        peaks=peaks[(peaks>=start)&(peaks<end)]
        for ti,r in zip(peaks,distance(peaks)):
            rows.append(dict(t_s=float(ti),body=body,kind=kind,distance_m=float(r)))
    return sorted(rows,key=lambda row: row['t_s'])
