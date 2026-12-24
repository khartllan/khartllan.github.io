"""Run the observatory query interface with on-demand float64 element blocks."""
import json
import numpy as np
from . import Atlas, observatory, queries, system
from .compact import Elements


class NeedBlocks(Exception):
    pass


class BrowserElements(Elements):
    def __init__(self):
        with np.load(system.DATA_DIR / 'nodes.npz') as info:
            self.t = info['t_nodes']
            self.fingerprint = str(info['fingerprint'])
            self.span = int(info['span'])
            if tuple(info['names']) != system.NAMES[1:] or not np.all(np.diff(self.t) > 0):
                raise ValueError('Invalid element index')
        self.ready = np.zeros((len(self.t) + self.span - 1) // self.span, dtype=bool)
        shape = (len(self.t), len(system.NAMES) - 1)
        self.blocks = {key: np.empty(shape + ((3,) if key in ('P','Q') else ()))
                       for key in ('a','h','k','P','Q','phi')}

    def install(self, block):
        start = block * self.span
        with np.load(system.DATA_DIR / f'orbit-{block}.npz') as data:
            for key, array in self.blocks.items():
                target = array[start:start+self.span]
                values = data[key]
                if values.shape != target.shape or values.dtype != target.dtype:
                    raise ValueError('Invalid orbital elements')
                target[:] = values
        self.ready[block] = True

    def at(self, t, index=slice(None)):
        # Both interpolation endpoints must be available, including across blocks.
        if not self.ready.all():
            left = np.clip(np.searchsorted(self.t, t) - 1, 0, len(self.t)-2)
            first, last = left // self.span, (left+1) // self.span
            if not (self.ready[first].all() and self.ready[last].all()):
                ids = np.unique([first, last])
                raise NeedBlocks(ids[~self.ready[ids]].tolist())
        return super().at(t, index)


elements = BrowserElements()
atlas = Atlas(elements)


def dispatch(name, params):
    fields = json.loads(params)
    if name not in observatory.OPS and name not in queries.QUERIES:
        raise ValueError('Unknown query')
    query = observatory.query if name in observatory.OPS else queries.query
    try:
        data = query(atlas, name, fields)
        return json.dumps({'value':data}, ensure_ascii=False, allow_nan=False, separators=(',',':'))
    except NeedBlocks as request:
        return json.dumps({'blocks':request.args[0]})
    except (ValueError, KeyError, TypeError, OverflowError) as error:
        return json.dumps({'error':str(error)}, ensure_ascii=False)
