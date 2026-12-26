"""Local observatory data endpoints. All reference times are elapsed SI seconds."""
from functools import lru_cache
import json
from itertools import combinations
from pathlib import Path

import numpy as np

from . import sky, system as s
from .events import _minima, _Site, _angle, _norm
from .queries import _horizon

WEB = Path(__file__).parent / "web"
NAMES = dict(Hagan="하간", Khartlan="카르틀란", Gnundeil="그눈데일", Zurkandi="주르칸디",
             Slonggon="슬롱곤", Harashirvu="하라시르부", Celethante="셀레탄테",
             Pertordiang="페르토르디앙", Arshalrik="아르샬릭", Nussalente="누살렌테")
SITES = [
    ("나이유마 고산호", -64.44051921, 66.1281284, 2540),
    ("나이유마 남쪽 대호", -64.98982964, 65.71305396, 354),
    ("흐루스크룽 중앙 고원", 24.83620269, -120.66531054, 7493),
    ("하즈투른 산맥", 39.47745565, 66.6526897, 4448),
    ("파르샤웅 산맥", 59.48614792, 99.21505866, 1362),
    ("아랑상가르 북사면", -18.96627733, 36.96565048, 2074),
]
OPS = ("config", "frame", "horizon", "encounters", "almanac", "orbits", "trends", "globe")


def config(atlas):
    c = atlas.coverage()
    return dict(year_s=float(s.T_KH_ORBIT), day_s=float(s.T_SOLAR), sidereal_s=s.T_SID,
                epoch_year=atlas.calendar.epoch_year, start_s=c["start_s"], end_s=c["end_s"],
                names=NAMES, limits=s.VISION_LIMITS, model=c["model_id"], method=c["method"],
                galactic_pole=s.GAL_TO_ECL[:,2].tolist(),
                sites=[dict(name=n, lat=x, lon=y, height_m=h) for n,x,y,h in SITES])


@lru_cache(maxsize=1)
def catalog():
    """Little-endian float64 records of relative ecliptic position, velocity, magnitude and RGB."""
    p,v,m,c = sky._catalog()
    rgb = [int(str(x)[1:],16) for x in c]
    return np.column_stack((p @ s.GAL_TO_ECL.T, v @ s.GAL_TO_ECL.T, m, rgb)).astype("<f8").tobytes()


def _observer(params):
    site = {k:float(params.get(k,0)) for k in ("lat","lon","height_m")}
    sky.validate_observer(**site)
    site["horizon"] = _horizon(params["horizon"]) if "horizon" in params else None
    return site


def frame(atlas, params):
    t = float(params["t"])
    site = _observer(params)
    view = atlas.sky_at(t, **site, vision=params.get("vision","기본"))
    view["observer"].pop("horizon_deg", None)
    return dict(t_s=t, sky=view, positions={n:p.tolist() for n,p in atlas.eph.positions(t).items()},
                moons={n:p.tolist() for n,p in s.satellite_positions(t).items()})


@lru_cache(maxsize=32)
def horizon(lat,lon,height_m,climate_roots=None):
    for i,(_,x,y,h) in enumerate(SITES):
        if abs(x-lat)<1.e-7 and abs(y-lon)<1.e-7 and height_m in (None,h):
            return json.loads((WEB/"assets"/f"ridge{i}.json").read_text(encoding="utf8"))
    return dict(height_m=height_m or 0, horizon=None, silhouette=None, source="flat")


def encounters(atlas, params):
    """Refine local minima of separation of planets or observer-to-comet distance."""
    start,end=atlas._interval(float(params["start"]),float(params["end"]))
    if end-start>s.T_KH_ORBIT+.001:
        raise ValueError("한 번에 한 기준년까지 검색할 수 있습니다.")
    site=_Site(atlas.eph,**_observer(params))
    cluster=params.get("kind")=="cluster"
    if not cluster and params.get("kind")!="comet":
        raise ValueError("검색 종류를 확인해 주세요.")
    limit=float(params.get("limit",30 if cluster else 5))
    count=int(params.get("count",3))
    if not (0<limit<=180 and 3<=count<=5):
        raise ValueError("각도 또는 행성 수가 범위를 벗어났습니다.")
    names = [n for n in s.NAMES[1:-1] if n!="Khartlan"]
    step = 12*3600.
    grid=np.arange(np.floor(start/step)-2,np.ceil(end/step)+3)*step
    grid=np.unique(np.clip(grid,*atlas.eph.bounds))
    rows=[]
    def directions(t):
        pos=atlas.eph.positions(t)
        obs=pos["Khartlan"]+site.offset(t)
        return {n:pos[n]-obs for n in (names if cluster else ["Pertordiang"])}
    def distance(v, bodies):
        if not cluster:
            return _norm(v["Pertordiang"])/s.AU
        return np.degrees(np.maximum.reduce([_angle(v[a],v[b]) for a,b in combinations(bodies,2)]))
    samples=directions(grid)
    for bodies in (combinations(names,count) if cluster else [("Pertordiang",)]):
        def objective(t):
            return distance(directions(t),bodies)
        initial=distance(samples,bodies)
        if np.min(initial)>limit+(4 if cluster else .04):
            continue
        t=_minima(objective,grid,initial)
        t=t[(t>=start)&(t<end)]
        values=objective(t)
        for ti,val in zip(t,values):
            if val>limit:
                continue
            alts=[site.horizontal(n,ti) for n in bodies]
            rows.append(dict(kind="cluster" if cluster else "comet", body=bodies[0],
                        bodies=list(bodies), peak_s=float(ti),peak_date=atlas.calendar.from_seconds(float(ti)),
                        visible=all(float(x[2])>0 for x in alts),alt_deg=min(float(x[0]) for x in alts),
                        **{("separation_deg" if cluster else "distance_au"):float(val)}))
    return dict(events=sorted(rows,key=lambda q:q["peak_s"]),meta=atlas._meta(start_s=start,end_s=end))


def query(atlas, op, params):
    if op=="config":
        return config(atlas)
    if op=="frame":
        return frame(atlas,params)
    if op=="horizon":
        site=_observer(params)
        return horizon(site["lat"],site["lon"],site["height_m"] if "height_m" in params else None,
                       getattr(atlas, "climate_roots", None))
    if op=="encounters":
        return encounters(atlas,params)
    if op=="almanac":
        from . import almanac as module
    elif op in ("orbits","trends"):
        from . import dynamics as module
    elif op=="globe":
        from . import globe as module
    else:
        raise ValueError("Unknown operation")
    return module.query(atlas,op,params)
