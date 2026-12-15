"""Kernveil - curated website and codebase security checks.

The Python port of the ``kernveil`` npm package: the same check ids, the
same three codebase tiers and the same CLI, with zero dependencies.
"""

from __future__ import annotations

from .ai import ai_configured, ai_review
from .code_scan import CODE_TIERS, code_scan
from .web_scan import CHECKS, is_blocked_address, normalize_host, scan, to_preview

__version__ = "0.1.0"

__all__ = [
    "CHECKS",
    "CODE_TIERS",
    "ai_configured",
    "ai_review",
    "code_scan",
    "is_blocked_address",
    "normalize_host",
    "scan",
    "to_preview",
    "__version__",
]
