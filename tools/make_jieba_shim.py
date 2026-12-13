import os
import textwrap

SP = r"E:\AI\gsv\venv\Lib\site-packages"
pkg = os.path.join(SP, "jieba_fast")
posseg = os.path.join(pkg, "posseg")
os.makedirs(posseg, exist_ok=True)

init_py = textwrap.dedent('''
    """jieba_fast 兼容层：转发到纯 Python 版 jieba"""
    import logging
    import jieba as _j
    from jieba import *  # noqa
    from jieba import cut, cut_for_search, lcut, lcut_for_search, add_word, del_word, load_userdict, initialize, Tokenizer

    __version__ = getattr(_j, "__version__", "0.42.1")

    def setLogLevel(level=None):
        _j.setLogLevel(level if level is not None else logging.INFO)
''')
with open(os.path.join(pkg, "__init__.py"), "w", encoding="utf-8") as f:
    f.write(init_py)

posseg_py = textwrap.dedent('''
    """jieba_fast.posseg 兼容层"""
    from jieba.posseg import *  # noqa
    from jieba.posseg import cut, lcut, dt, pair, POSTokenizer
''')
with open(os.path.join(posseg, "__init__.py"), "w", encoding="utf-8") as f:
    f.write(posseg_py)

import sys
sys.path.insert(0, SP)
import jieba_fast
import jieba_fast.posseg as psg
import logging
jieba_fast.setLogLevel(logging.CRITICAL)
print("jieba_fast OK ->", jieba_fast.__version__)
print("posseg lcut:", psg.lcut("博士，今天的采购清单我整理好了。"))