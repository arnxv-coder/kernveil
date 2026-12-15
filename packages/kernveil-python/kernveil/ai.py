"""Optional AI review for deep scans.

The deterministic checks decide what is suspicious; the AI only reads
those findings and explains them. It is off unless all three environment
variables are set (any OpenAI-compatible endpoint):

    KERNVEIL_AI_URL    e.g. https://api.openai.com/v1
    KERNVEIL_AI_KEY    your provider key - never printed
    KERNVEIL_AI_MODEL  the model you have access to

Only the finding lines are sent (file:line, message, masked evidence) -
never the code itself.
"""

from __future__ import annotations

import json
import os
import urllib.request


def ai_configured(env: dict | None = None) -> bool:
    env = env if env is not None else os.environ
    return bool(env.get("KERNVEIL_AI_URL") and env.get("KERNVEIL_AI_KEY") and env.get("KERNVEIL_AI_MODEL"))


def _post_json(url: str, payload: dict, headers: dict, timeout: int = 30) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read())


def ai_review(report: dict, env: dict | None = None, post=_post_json) -> dict:
    """Ask the configured model to triage a scan report.

    Never raises: returns ``{configured, text?}`` or ``{configured, error}``.
    """
    env = env if env is not None else os.environ
    if not ai_configured(env):
        return {"configured": False, "error": "Set KERNVEIL_AI_URL, KERNVEIL_AI_KEY and KERNVEIL_AI_MODEL to enable the AI review."}

    lines: list[str] = []
    for check in report.get("checks", []):
        for f in check.get("findings", []):
            lines.append(f"{f.get('file')}:{f.get('line')} [{check.get('title')}] {f.get('message')} :: {f.get('evidence')}")
    if not lines:
        return {"configured": True, "text": "Nothing to review - the deterministic scan found no findings."}

    prompt = (
        "You are a careful security reviewer. A static scan of a codebase produced the findings below. "
        "For each one, say in one short line whether it looks like a true positive and the single most useful fix. "
        "Do not invent findings. End with a one-line priority.\n\n" + "\n".join(lines[:40])
    )
    url = env["KERNVEIL_AI_URL"].rstrip("/") + "/chat/completions"
    payload = {"model": env["KERNVEIL_AI_MODEL"], "messages": [{"role": "user", "content": prompt}], "max_tokens": 700}
    headers = {"authorization": "Bearer " + env["KERNVEIL_AI_KEY"]}
    try:
        data = post(url, payload, headers)
        text = (((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
        return {"configured": True, "text": text or "The provider returned an empty answer."}
    except Exception as err:  # noqa: BLE001 - the AI step must never break a scan
        return {"configured": True, "error": "AI review failed: " + str(err)}
