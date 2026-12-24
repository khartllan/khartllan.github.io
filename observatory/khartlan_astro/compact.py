"""Continuous mean longitude interpolation."""
import numpy as np


class Elements:
    def at(self,t,index=slice(None)):
        k=np.clip(np.searchsorted(self.t,t)-1,0,len(self.t)-2)
        weight=(t-self.t[k])/(self.t[k+1]-self.t[k])
        if isinstance(index,slice):
            weight=weight[...,None]

        def interp(key,w=weight):
            a=self.blocks[key]
            lo=a[k,index]
            return lo+(a[k+1,index]-lo)*w

        a,h,g,M=interp('a'),interp('h'),interp('k'),interp('phi')%(2*np.pi)
        P,Q=interp('P',weight[...,None]),interp('Q',weight[...,None])
        P/=np.linalg.norm(P,axis=-1,keepdims=True)
        Q-=P*(P*Q).sum(axis=-1,keepdims=True)
        Q/=np.linalg.norm(Q,axis=-1,keepdims=True)
        F=M
        for _ in range(10):
            sn,cs=np.sin(F),np.cos(F)
            F=F-(F-h*sn+g*cs-M)/(1-h*cs-g*sn)
        beta=1/(1+np.sqrt(1-h*h-g*g))
        sn,cs=np.sin(F),np.cos(F)
        x=a*((1-beta*g*g)*cs+beta*h*g*sn-h)
        y=a*((1-beta*h*h)*sn+beta*h*g*cs-g)
        return x[...,None]*P + y[...,None]*Q
