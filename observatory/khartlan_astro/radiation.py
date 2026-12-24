"""Airless, unobscured irradiance on the reference sphere in W/m²."""
import math

import numpy as np

from . import system as sys


def reference_bins(lat):
    """Twelve equal-time horizontal irradiance means used by climate500.

    Bin 0 is centred on periapsis. By conservation of angular momentum the
    integral of 1/r² is proportional to the change of unwrapped true anomaly.
    """
    if not -90 <= lat <= 90:
        raise ValueError("Latitude must be in [-90,90]")
    e = sys.E_KH
    ma = (np.arange(13)-0.5) * (2*np.pi/12)
    ea = ma.copy()
    for _ in range(5):
        ea -= (ea - e*np.sin(ea) - ma)/(1 - e*np.cos(ea))
    ta = np.unwrap(np.arctan2(math.sqrt(1-e*e)*np.sin(ea), np.cos(ea)-e))
    annual = sys.L_hagan/(4*math.pi*sys.A_KH**2*math.sqrt(1-e*e))
    return annual * np.diff(ta)/np.diff(ma) * math.sin(math.radians(90-abs(lat)))/math.pi


def _rotation(eph, t, lat):
    pos = eph.positions(t)
    to_sun = pos["Hagan"] - pos["Khartlan"]
    radius = np.linalg.norm(to_sun, axis=-1)
    sun = to_sun / radius[..., None]
    flux = sys.L_hagan / (4*math.pi*radius**2)
    phi = math.radians(lat)
    offset = math.sin(phi)*sun[..., 2]
    amp = math.sin(math.radians(90-abs(lat)))*np.hypot(sun[..., 0], sun[..., 1])
    # Handle both polar day and polar night, including exactly on a pole.
    cosine = np.divide(-offset, amp, out=np.zeros_like(amp), where=amp > 0)
    angle = np.where(amp > 0, np.arccos(np.clip(cosine, -1., 1.)),
                     np.where(offset > 0., math.pi, 0.))
    mean = (angle*offset + amp*np.sin(angle)) / math.pi
    return sun, radius, flux, offset, amp, flux*np.maximum(0., mean)


def insolation_bins(eph, start, end, *, lat=0., bins=12):
    """Mean of the rotation-averaged flux in equal time bins, in W/m².

    Uses the perturbed orbit between the supplied endpoints. Bins have no
    implicit alignment to the nearest periapsis or to calendar months.
    """
    if not (-90 <= lat <= 90 and eph.bounds[0] <= start < end <= eph.bounds[1]):
        raise ValueError("Invalid latitude or interval outside ephemeris coverage")
    if not isinstance(bins, int) or not 1 <= bins <= 4096:
        raise ValueError("Expected 1 to 4096 bins")
    edges = np.linspace(start, end, bins+1)
    if np.any(np.diff(edges) <= 0):
        raise ValueError("Bins are below numerical resolution at these dates")
    # Eight-point Gaussian quadrature per panel. Keep each panel below
    # 1/12 of a reference year, even when averaging multi-year periods.
    panels = math.ceil((end-start)*12/(bins*sys.T_KH_ORBIT))
    if panels*bins > 16384:
        raise ValueError("Requested period too long. Split into shorter intervals")
    nodes, weights = np.polynomial.legendre.leggauss(8)
    frac = ((nodes+1.)/2 + np.arange(panels)[:, None])/panels
    times = edges[:-1, None, None] + np.diff(edges)[:, None, None]*frac
    values = _rotation(eph, times.ravel(), lat)[-1].reshape(times.shape)
    means = np.mean(values @ (weights/2), axis=1)
    return dict(lat_deg=float(lat), edges_s=edges.tolist(), mean_w_m2=means.tolist(),
                model="perturbed_orbit_rotation_average")


def insolation(eph, t, *, lat=0., lon=0.):
    """N-body instantaneous flux and a rotation mean at fixed distance and declination.

    No weather, atmosphere, obstructions or eclipse attenuation is applied.
    Reference bins use the original zero-obliquity, unperturbed climate orbit.
    """
    if not -90 <= lat <= 90 or not -180 <= lon <= 180 or not math.isfinite(t):
        raise ValueError("Invalid latitude, longitude or time")
    sun, radius, flux, offset, amp, mean = _rotation(eph, float(t), lat)
    theta = (t % sys.T_SID)*(2*math.pi/sys.T_SID) + math.radians(lon)
    projected = offset + amp*math.cos(theta - math.atan2(sun[1], sun[0]))
    return dict(t_s=float(t), lat_deg=float(lat), lon_deg=float(lon),
                distance_au=float(radius/sys.AU), normal_w_m2=float(flux),
                horizontal_w_m2=float(flux*max(0., projected)),
                daily_mean_w_m2=float(mean),
                reference_bins_w_m2=reference_bins(lat).tolist(),
                daily_model="rotation_mean_at_fixed_distance_and_declination",
                reference_model="climate500_periapsis_centered")
