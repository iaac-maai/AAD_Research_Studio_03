"""Turn each fault from the check into one instruction the crew can act on at once.

Read on a phone next to the cage or mat, so one line each, in the worker's words:
- which bar, counted as they would count it on the photo ("the 3rd bar from the left of the photo"), never the
  app's track numbers (the worker may stand on any side, so the photo is the reference);
- what to do with it, with a direction and a distance ("move it 35 mm to the left");
- when the photo can't be sure, measure first ("measure with a tape ... it should be 150 mm");
- a wrong bend said plainly ("Check the hook of the 6th stirrup from the top of the photo:
  it isn't bent round the bar to 135°").
In brackets: what the photo reads against what the drawing needs. Every instruction waits for the same human
review as its fault. The track numbers of the bars each line is about go alongside (fix_ids), for the photo
markers only.
"""

from __future__ import annotations

import math


def _n(n: int, word: str) -> str:
    """'1 tie', '2 ties'."""
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _ord(n: int) -> str:
    """1st, 2nd, 3rd, 4th, 11th, 22nd."""
    end = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{end}"


def _bar(n: int | None, side: str) -> str:
    return f"the {_ord(n)} bar from the {side} of the photo" if n else "the marked bar"


def _two(item: dict) -> str:
    """'the 2nd and 3rd bar from the left of the photo'."""
    a, b = item["between"]
    return f"the {_ord(a)} and {_ord(b)} bar from the {item['side']} of the photo"


def _one(item: dict) -> str:
    """The bar a check names, as the worker counts it."""
    places = item.get("places") or []
    return _bar(places[0], item.get("side", "left")) if places else "the marked bar"


def _away(side: str, forward: bool) -> str:
    """Which way to move along the row: 'to the right' / 'to the left', or 'down' / 'up' for flat bars."""
    if side == "top":
        return "down" if forward else "up"
    return "to the right" if forward else "to the left"


def _hook(item: dict) -> str:
    """'the hook of the 4th stirrup from the top of the photo', else 'the hook at the top left'."""
    if item.get("stirrup"):
        return f"the hook of the {_ord(item['stirrup'])} stirrup from the top of the photo"
    return f"the hook at the {item.get('where') or 'marked spot'}"


def _ask(item: dict) -> str:
    """Drawing against the code: a question for the engineer, with the two numbers."""
    d, m, e = item.get("detail", ""), item.get("measured"), item.get("expected")
    if "hooks" in d:
        return f"Ask the engineer: the drawing has {m}° hooks, the code needs {e}°."
    if "mm ties" in d:
        return f"Ask the engineer: the drawing has Ø{m:g} ties, the code needs at least Ø{e:g}."
    if "ties every" in d:
        return f"Ask the engineer: the drawing has ties every {m:g} mm, the code allows {e:g} mm max."
    return "Ask the engineer before the pour."


def _spacing(item: dict) -> str:
    m, e = item["measured"], item["expected"]
    if "between" not in item:  # no places (older results)
        return f"Measure the gap between the marked bars: it should be {e:g} mm (the photo reads {m:g} mm)."
    two = _two(item)
    if m > 1.5 * e:
        return f"Add a bar between {two} (the gap is {m:g} mm, the drawing has {e:g} mm)."
    if m < e:
        return (f"Move {two} {round(e - m):g} mm further apart, then check with a tape "
                f"(now {m:g} mm, should be {e:g} mm).")
    return (f"Move {two} {round(m - e):g} mm closer together, then check with a tape "
            f"(now {m:g} mm, should be {e:g} mm).")


def _measure(item: dict) -> str | None:
    """A reading too close to call from the photo: the worker measures it, not the app."""
    c, m, e = item["check"], item.get("measured"), item.get("expected")
    if m is None or e is None:
        return None
    if c == "spacing" and "between" in item:
        return f"Measure between {_two(item)} with a tape: it should be {e:g} mm (the photo reads about {m:g} mm)."
    if c == "spacing":
        return f"Measure the gap between the marked bars with a tape: it should be {e:g} mm (the photo reads {m:g})."
    if c == "hook_tail":
        return f"Measure the tail of {_hook(item)} with a tape: at least {e:g} mm (the photo reads {m:g})."
    if c == "lap_length":
        return f"Measure the overlap at {_one(item)} with a tape: at least {e:g} mm (the photo reads {m:g})."
    if c == "tie_spacing":
        return f"Measure the tie gaps with a tape: at most {e:g} mm (the photo reads {m:g})."
    return None


def _fix(item: dict) -> str | None:
    c, m, e = item["check"], item.get("measured"), item.get("expected")
    if c == "bar_count":
        if m < e:
            return f"Add {_n(e - m, 'bar')}: the drawing has {e} across, the photo shows {m}."
        return f"Count the bars across by hand before removing any: the drawing has {e}, the photo shows {m}."
    if c == "spacing":
        return _spacing(item)
    if c == "bar_size":
        return (f"Check {_one(item)} with a caliper: it looks Ø{round(m)}, the drawing says Ø{e:g}. "
                "Swap it if it is the wrong size.")
    if c == "tie_spacing":
        n = max(1, math.ceil(m / e) - 1)  # ties to add so no gap is over the limit
        return (f"Add {_n(n, 'tie')} {item['from_mm']:g}–{item['to_mm']:g} mm below the top tie "
                f"(gap {m:g} mm, max {e:g} mm here).")
    if c == "hook_angle":
        return (f"Check {_hook(item)}: it isn't bent round the bar to {e}° (the photo reads {m}°; "
                f"a hook that isn't closed opens in an earthquake).")
    if c == "hook_tail":
        return (f"Tail too short on {_hook(item)}: replace that stirrup with one with a longer tail "
                f"(tail {m:g} mm, needs {e:g} mm).")
    if c == "lap_length":
        return (f"Lap too short at {_one(item)}: add a splice bar beside it, lapping {e:g} mm each way "
                f"(overlap now {m:g} mm).")
    if c == "schedule_vs_code":
        return _ask(item)
    return None


HOOKS_BY_HAND = "Check every stirrup hook by hand: the app couldn't see them in this photo."


def instructions(result: dict, with_ids: bool = False) -> list:
    """One instruction per fault, in the order of the checks, then one 'measure it' line per reading too close
    to call. With with_ids, each comes as (text, track ids of the bars it is about) for the photo markers."""
    items = result["checks"]
    fails = [i for i in items if i["status"] == "fail"]
    gap = any(i["check"] == "spacing" and i["measured"] > 1.5 * i["expected"] for i in fails)
    if gap:  # the gap line already says where to add the bar, so the bare count line would repeat it
        fails = [i for i in fails if not (i["check"] == "bar_count" and i["measured"] < i["expected"])]
    out, skip = [], set()
    extra = any(i["check"] == "bar_count" and i["measured"] > i["expected"] for i in fails)
    for k, item in enumerate(fails):  # an extra bar first: it is the one thing to take out
        if k in skip:
            continue
        nxt = fails[k + 1] if k + 1 < len(fails) else None
        gone = _extra_bar(item, nxt, extra)
        if gone:
            out.append(gone)
            skip |= {k, k + 1} if nxt is not None and gone[2] else {k}
    if any(k in skip for k in range(len(fails))):  # the remove line says it: no "count by hand" line as well
        skip |= {k for k, i in enumerate(fails) if i["check"] == "bar_count" and i["measured"] > i["expected"]}
    out = [(t, ids) for t, ids, _ in out]
    for k, item in enumerate(fails):
        if k in skip:
            continue
        moved = _shifted_bar(item, fails[k + 1] if k + 1 < len(fails) else None)
        if moved:
            out.append(moved)
            skip.add(k + 1)
            continue
        text = _fix(item)
        if text:
            out.append((text, item.get("track_ids", [])))
    if any(i["check"] == "hooks" and i["status"] == "unknown" for i in items):  # never stay silent on the hooks
        out.append((HOOKS_BY_HAND, []))
    for item in items:
        if item.get("near_limit"):
            text = _measure(item)
            if text:
                out.append((text, item.get("track_ids", [])))
    return out if with_ids else [t for t, _ in out]


def _shifted_bar(a: dict, b: dict | None) -> tuple[str, list] | None:
    """One bar out of place makes two spacing faults side by side: one gap too wide, the next too
    narrow, sharing that bar. Say it once: which bar, how far, which way."""
    if not b or a["check"] != "spacing" or b["check"] != "spacing" or "between" not in a or "between" not in b:
        return None
    shared = set(a["between"]) & set(b["between"])
    e = a.get("expected")
    if len(shared) != 1 or not e or b.get("expected") != e:
        return None
    m1, m2 = a["measured"], b["measured"]
    if max(m1, m2) > 1.5 * e or (m1 - e) * (m2 - e) >= 0:
        return None  # a missing bar, or both gaps off the same way: not one shifted bar
    n = shared.pop()
    wide = a if m1 > m2 else b  # move the bar into the wide gap
    forward = max(wide["between"]) > n
    off = round(abs(m1 - m2) / 2)
    side = a["side"]
    bar_id = a["track_ids"][a["between"].index(n)]
    return (f"Move {_bar(n, side)} {off:g} mm {_away(side, forward)}, then check with a tape "
            f"(gaps {m1:g} and {m2:g} mm, should be {e:g} mm).", [bar_id])


def _extra_bar(a: dict, b: dict | None, extra: bool) -> tuple[str, list, bool] | None:
    """A bar too many. Put in the middle of a space, it makes two short gaps side by side that add up to one
    spacing; put outside the last bar, it makes one short gap at the edge. Either way: remove that bar.
    Returns (text, its track id, whether it used b too)."""
    if not extra or a["check"] != "spacing" or "between" not in a:
        return None
    e = a.get("expected")
    if (b and b["check"] == "spacing" and "between" in b and b.get("expected") == e
            and len(set(a["between"]) & set(b["between"])) == 1):
        m1, m2 = a["measured"], b["measured"]
        if m1 < e and m2 < e and abs(m1 + m2 - e) <= 0.35 * e:
            n = (set(a["between"]) & set(b["between"])).pop()
            bar_id = a["track_ids"][a["between"].index(n)]
            return (f"Remove {_bar(n, a['side'])}: it is an extra bar, between two bars that are already "
                    f"{m1 + m2:g} mm apart (the drawing has {e:g} mm).", [bar_id], True)
    m = a["measured"]
    if m < 0.75 * e:  # one short gap at the edge of the mat: the outer bar is the extra one
        lo, hi = a["between"]
        if lo == 1 or hi == a.get("last"):
            n = lo if lo == 1 else hi
            bar_id = a["track_ids"][a["between"].index(n)]
            return (f"Remove {_bar(n, a['side'])}: it is an extra bar, only {m:g} mm from the next one "
                    f"(the drawing has {e:g} mm).", [bar_id], False)
    return None
