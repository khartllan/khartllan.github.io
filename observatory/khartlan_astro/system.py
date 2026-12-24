"""Physical model of khartlan_unified, frozen independently of the desktop app."""
import json
from pathlib import Path
import numpy as np

# ────────────────────────────────────────────────────────────────────
# 1. 물리 상수 (SI) — 노트북 4절과 동일
# ────────────────────────────────────────────────────────────────────
G      = 6.67430e-11
AU     = 1.496e11
MSUN   = 1.989e30
DAY    = 86400.0
YEAR   = 365.25 * DAY
SIGMA  = 5.67e-8
L_SUN  = 3.846e26
LY     = 9.4607e15
KMS    = 1e3
LY_PC  = 0.306601

# 항성 하간
HAGAN_RADIUS  = 7.784e8
HAGAN_DENSITY = 1027
HAGAN_TEMP    = 5843
M_STAR  = HAGAN_DENSITY * (4/3) * np.pi * HAGAN_RADIUS**3
GM_STAR = G * M_STAR

# 광도·골디락스·카르틀란 근일점 D01
L_hagan  = 4 * np.pi * HAGAN_RADIUS**2 * SIGMA * HAGAN_TEMP**4
gold_min = 0.95 * AU * np.sqrt(L_hagan / L_SUN)
gold_max = 1.37 * AU * np.sqrt(L_hagan / L_SUN)
D01      = gold_min + 0.34 * (gold_max - gold_min)

# 카르틀란 궤도·물성
E_KH  = 0.061
A_KH  = D01 / (1 - E_KH)
R_KH  = 8107e3
D_KH  = 6427
M_KH  = D_KH * (4/3) * np.pi * R_KH**3

# 자전·태양일
ROT_H      = 33.16
T_SID      = ROT_H * 3600.0
T_KH_ORBIT = 2 * np.pi * np.sqrt(A_KH**3 / GM_STAR)
T_SOLAR    = 1.0 / (1.0/T_SID - 1.0/T_KH_ORBIT)
KH_HOUR    = T_SOLAR / 24.0

# 은하(밤하늘)
R_HAGAN_LY   = 1.73e4
V_FLAT_KMS   = 220.0
PECULIAR_KMS = 20.0
DISK_FLATTEN = 0.3
HAGAN_POS_GAL = np.array([R_HAGAN_LY, 0.0, 0.0])

# 시드
STAR_SEED      = 43846
SAT_PHASE_SEED = 59940
FLYBY_SEED     = 42

# 은하계 -> 황도 관성계 고정 회전 (세계관 상수)
_ga = np.deg2rad([30.0, 62.9, 15.0])

# ────────────────────────────────────────────────────────────────────
# 2. 천체 테이블 — 노트북 6절과 동일
# ────────────────────────────────────────────────────────────────────
# name, density, radius[m], dist[xD01], incl[deg], node[deg], ecc_base, color
PLANET_TABLE = [
    ("Gnundeil",   5578,  3570e3,   0.38,  3.7,   30.4, 0.030, "#c98b5a"),
    ("Khartlan",   6427,  8107e3,   1.00,  0.0,    0.0, 0.061, "#4a90d9"),
    ("Zurkandi",   4033,  2390e3,   3.20,  1.5,   55.8, 0.070, "#b7c15a"),
    ("Slonggon",   1126, 70911e3,   7.50, -2.1,   47.5, 0.085, "#d8b26e"),
    ("Harashirvu",  786, 57632e3,  12.10,  0.9,  148.6, 0.100, "#9ad0d8"),
    ("Celethante", 1351, 25872e3,  25.80, -1.24, 104.2, 0.120, "#a98cd8"),
]
# name, dist_from_khartlan[m], density, radius[m], incl_offset[deg], color
SATELLITE_TABLE = [
    ("Arshalrik",  68653e3,  2879,  552e3,  4.07, "#d9cbb0"),
    ("Nussalente", 413304e3, 3304, 1303e3, -2.71, "#b0bcd9"),
]
# name, density, radius[m], perihelion[xD01], incl[deg], node[deg], ecc, color
COMET_TABLE = [
    ("Pertordiang", 518, 6.74e3, 0.78, 63.0, 88.0, 0.60, "#e8e8f0"),
]
FLYBY_DIRECTION = 35.0
FLYBY_SPREAD    = 45.0
ECC_JITTER      = 0.015


# ────────────────────────────────────────────────────────────────────
# 3. 회전 유틸
# ────────────────────────────────────────────────────────────────────
def rot_z(t):
    c, s = np.cos(t), np.sin(t)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def rot_x(t):
    c, s = np.cos(t), np.sin(t)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])

def orbit_rotation(incl_deg, node_deg, argp_deg):
    return rot_z(np.deg2rad(node_deg)) @ rot_x(np.deg2rad(incl_deg)) @ rot_z(np.deg2rad(argp_deg))

GAL_TO_ECL = rot_z(_ga[0]) @ rot_x(_ga[1]) @ rot_z(_ga[2])


# ────────────────────────────────────────────────────────────────────
# 4. 궤도 요소 (떠돌이별 흔적) — 노트북 8절
# ────────────────────────────────────────────────────────────────────
def build_orbital_elements(seed=FLYBY_SEED):
    rng = np.random.default_rng(seed)
    els = []
    for name, dens, rad, dist_mult, incl, node, ecc_base, color in PLANET_TABLE:
        if name == "Khartlan":
            ecc = ecc_base
            rp = dist_mult * D01
            a = rp / (1 - ecc)
            arg_peri = 0.0
        else:
            ecc = max(0.0, ecc_base + rng.normal(0, ECC_JITTER))
            a = dist_mult * D01
            arg_peri = rng.normal(FLYBY_DIRECTION, FLYBY_SPREAD)
        els.append(dict(name=name, density=dens, radius=rad, a=a, e=ecc,
                        incl=incl, node=node, arg_peri=arg_peri, color=color, kind="planet"))
    for name, dens, rad, peri_mult, incl, node, ecc, color in COMET_TABLE:
        rp = peri_mult * D01
        a = rp / (1 - ecc)
        els.append(dict(name=name, density=dens, radius=rad, a=a, e=ecc,
                        incl=incl, node=node,
                        arg_peri=rng.normal(FLYBY_DIRECTION, FLYBY_SPREAD),
                        color=color, kind="comet"))
    return els

ORBITAL_ELEMENTS = build_orbital_elements()
P_COLOR  = {"Hagan": "#ffcc33", **{el["name"]: el["color"] for el in ORBITAL_ELEMENTS}}
P_RADIUS = {el["name"]: el["radius"] for el in ORBITAL_ELEMENTS}


def initial_states():
    """N체 적분용 초기 상태 (하간 원점 정지 + 각 천체 근일점 배치). 노트북 10절과 동일."""
    names = ["Hagan"]
    pos = [np.zeros(3)]
    vel = [np.zeros(3)]
    mass = [HAGAN_DENSITY * (4/3) * np.pi * HAGAN_RADIUS**3]
    for el in ORBITAL_ELEMENTS:
        a, e = el["a"], el["e"]
        rp = a * (1 - e)
        vp = np.sqrt(GM_STAR * (1 + e) / rp)
        R = orbit_rotation(el["incl"], el["node"], el["arg_peri"])
        p = R @ np.array([rp, 0, 0])
        v = R @ np.array([0, vp, 0])
        names.append(el["name"])
        pos.append(p); vel.append(v)
        mass.append(el["density"] * (4/3) * np.pi * el["radius"]**3)
    return names, np.array(pos), np.array(vel), np.array(mass)

DATA_DIR = Path(__file__).resolve().parent / "data"
NAMES = tuple(["Hagan"] + [el["name"] for el in ORBITAL_ELEMENTS])
VISION_LIMITS = {"기본": 6.5, "쓰쿠우후": 7.0, "몰로볼그": 7.5}
SAT_ELS = json.loads((DATA_DIR / "satellite_elements.json").read_text(encoding="utf8"))
for _s, _row in zip(SAT_ELS, SATELLITE_TABLE):
    assert _s["name"] == _row[0]
    _s["color"] = _row[-1]


def satellite_positions(t):
    """Planet-centred inertial metres, analytical circular orbits with nodal precession."""
    t = np.asarray(t, dtype=float)
    if not np.isfinite(t).all():
        raise ValueError("Time must be finite")
    out = {}
    for s in SAT_ELS:
        u = s["u0"] + s["n"] * t
        node = s["node0"] + s["node_dot"] * t
        inc = np.deg2rad(s["incl"])
        x, y = s["d"] * np.cos(u), s["d"] * np.sin(u)
        c, d = np.cos(node), np.sin(node)
        out[s["name"]] = np.stack((c*x - d*y*np.cos(inc), d*x + c*y*np.cos(inc),
                                    y*np.sin(inc)), axis=-1)
    return out


satellite_pos_at = satellite_positions
