"""Reads AIST++ files. They are pickles, which can run code when opened, so only
plain numpy arrays are let through.
"""

import pickle
import io
import glob
import os
import re
import numpy as np

OK = {
    ("numpy", "ndarray"),
    ("numpy", "dtype"),
    ("numpy.core.multiarray", "_reconstruct"),
    ("numpy.core.multiarray", "scalar"),
    ("numpy._core.multiarray", "_reconstruct"),
    ("_codecs", "encode"),
}


class U(pickle.Unpickler):
    def find_class(s, m, n):
        if (m, n) in OK:
            return super().find_class(m, n)
        raise ValueError((m, n))


def load(p):
    return U(open(p, "rb"), encoding="latin1").load()


DATA = os.environ.get("AIST", "data")  # holds keypoints3d/, motions/ and ignore_list.txt
WORK = os.environ.get("WORK", "work")  # everything these scripts produce
os.makedirs(WORK, exist_ok=True)
