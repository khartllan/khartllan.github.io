"""Read published, archived, or compact ephemerides with strict coverage."""
from __future__ import annotations
import numpy as np
from .system import NAMES, T_KH_ORBIT, YEAR


class Ephemeris:
    """Compact ephemeris supplied by the worker."""
    def __init__(self, elements):
        self._elements = elements
        self.bounds = (float(elements.t[0]), float(elements.t[-1]))
        self.method = 'interpolated-elements'
        self.model_id = f'{elements.fingerprint}/{self.method}/{int(self.bounds[-1])}'

    def coverage(self):
        low,high=self.bounds
        return dict(model_id=self.model_id, method=self.method, bodies=list(NAMES),
                    origin='Hagan',start_s=low,end_s=high,
                    earth_years=(high-low)/YEAR,reference_years=(high-low)/T_KH_ORBIT,
                    samples=len(self._elements.t))

    def _check(self,t):
        t=np.asarray(t,dtype=float)
        if not np.all((t>=self.bounds[0]) & (t<=self.bounds[1])):
            raise ValueError(f"Time is outside ephemeris coverage {self.bounds} seconds")
        return t

    def _lookup(self, t, index):
        return self._elements.at(self._check(t), index)

    def positions(self,t):
        """Hagan-centred vectors in metres, scalar or arbitrary-shaped input."""
        data=self._lookup(t,slice(None))
        return {NAMES[0]:np.zeros_like(data[...,0,:]),
                **{name:data[...,i,:] for i,name in enumerate(NAMES[1:])}}

    def khartlan(self,t):
        return self._lookup(t,NAMES.index('Khartlan')-1)

    def state_at(self,t):
        """Position and finite-difference velocity (one-sided at either end)."""
        t=float(self._check(t))
        h=min(60.,(self.bounds[1]-self.bounds[0])/2)
        delta=np.array([-h,0.,h])
        if t-h<self.bounds[0]:
            delta+=h
        elif t+h>self.bounds[1]:
            delta-=h
        direction=int(np.argmin(np.abs(delta)))
        w=np.array(([-3.,4.,-1.],[-1.,0.,1.],[1.,-4.,3.])[direction])/(2*h)
        data=self.positions(t+delta)
        bodies={name:dict(position_m=p[direction].tolist(),velocity_m_s=(w@p).tolist())
                for name,p in data.items()}
        return dict(t_s=t,frame="Hagan, fixed inertial axes",bodies=bodies,
                    method=self.method,velocity_method="numerical derivative")
