"""Load a model only while it is needed, so three models fit in the free server's 512 MB.

All three of Diego's models (bars, stirrups, hooks) are wrapped in Lazy: loaded on first use, freed again with release(). The stirrup model is freed straight after its one
predict() per photo, before the hook classifier loads, so the two never sit in memory together.
Costs a fraction of a second per photo to load; the answers are exactly the same.
"""

from __future__ import annotations

import ctypes
import gc
import sys


def trim() -> None:
    """Hand freed memory back to the system. Linux (glibc) keeps it reserved otherwise, so the server's memory
    only grows from photo to photo; that is what took the free 512 MB server over the limit."""
    gc.collect()
    if sys.platform.startswith("linux"):
        try:
            ctypes.CDLL("libc.so.6").malloc_trim(0)
        except (OSError, AttributeError):
            pass


class Lazy:
    def __init__(self, factory, release_after: tuple[str, ...] = ()):
        self._factory, self._obj, self._release_after = factory, None, set(release_after)

    def _get(self):
        if self._obj is None:
            self._obj = self._factory()
        return self._obj

    def release(self):
        if self._obj is not None:
            self._obj = None
            trim()

    def __getattr__(self, name):
        attr = getattr(self._get(), name)
        if name in self._release_after and callable(attr):
            def call(*a, **kw):
                try:
                    return attr(*a, **kw)
                finally:
                    self.release()
            return call
        return attr
