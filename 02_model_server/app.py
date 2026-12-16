"""Concrete Evidence model server (Gradio): one photo in, the rebar check out.

A page for people (upload a photo, see the outlines and the fix list) and an API
for programs: `/predict` takes a base64 photo + the bar bending schedule (JSON)
+ the column zone and face, and returns the check result as JSON with the
annotated photo. The Cloudflare app calls `/predict`. Runs locally
(`python 02_model_server/app.py`) and on Render (render.yaml at the repo root).

It runs the model on ONNX Runtime, without PyTorch, so it fits Render's free
512 MB. A `.pt` file still works locally if Ultralytics is installed.

Settings, from the environment (Render: Environment tab):
  MODEL_PATH    weights to load: .onnx (ONNX Runtime) or .pt (Ultralytics); default models/best.onnx
  MODEL_REPO    a Hugging Face repo to download the weights from, e.g. iaac-maai/concrete-evidence-rebar
  MODEL_FILE    the file in that repo (default best.onnx)
  CLASS_RENAME  model class=our class, comma separated, e.g. stirrup=tie for Diego's model
  STIRRUP_FILE  optional: a second segmentation model for the stirrups in MODEL_REPO (Diego's best_s1024.onnx);
                bars then come from the main model only, stirrups from this one only
  HOOK_FILE     optional: the hook classifier in MODEL_REPO (hook_cls_m.onnx), run on every stirrup (hooks.py)
  STIRRUP_URL   optional: run the stirrup model on the stirrup server (stirrup_server.py) at this address
                instead of here; on Render's free 512 MB this server can't hold Gradio and that model at once
  MODEL_REVISION  optional: the Hugging Face branch or commit to download from (default main)
  ORT_THREADS, ORT_OPT  optional: ONNX Runtime threads and graph optimisation (see onnx_seg.session_options)
Without STIRRUP_FILE and HOOK_FILE the server runs one model, as before.
"""

import base64
import json
import os
import sys
from pathlib import Path

import cv2
import gradio as gr
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from concrete_evidence.check import summary  # noqa: E402
from concrete_evidence.infer import analyse  # noqa: E402
from concrete_evidence.views import mark_actions  # noqa: E402

EXAMPLE_SCHEDULE = (ROOT / "live" / "schedule_example.json").read_text()


def download(file: str) -> str:
    from huggingface_hub import hf_hub_download
    repo = os.environ["MODEL_REPO"]
    try:
        return hf_hub_download(repo, file, revision=os.environ.get("MODEL_REVISION") or None)
    except Exception as e:  # a wrong name and a private repo both end here
        raise SystemExit(f"could not download {file} from Hugging Face repo {repo}: check the name, "
                         f"and for a private repo set HF_TOKEN ({type(e).__name__})") from None


def load_extra():
    """The optional stirrup model and hook classifier (both ONNX, from MODEL_REPO)."""
    from concrete_evidence.lazy import Lazy  # loaded per photo, freed after: all three fit in 512 MB
    stirrup = hooks = None
    if os.environ.get("STIRRUP_URL"):  # the stirrup model on its own free server (stirrup_server.py)
        from concrete_evidence.remote_seg import RemoteSeg
        stirrup = RemoteSeg(os.environ["STIRRUP_URL"])
        stirrup.wake()  # when this server wakes, wake that one too
    elif os.environ.get("STIRRUP_FILE") and os.environ.get("MODEL_REPO"):
        from concrete_evidence.onnx_seg import OnnxSeg
        path = download(os.environ["STIRRUP_FILE"])
        stirrup = Lazy(lambda: OnnxSeg(path), release_after=("predict",))
    if os.environ.get("HOOK_FILE") and os.environ.get("MODEL_REPO"):
        from concrete_evidence.hooks import HookClassifier
        hpath = download(os.environ["HOOK_FILE"])
        hooks = Lazy(lambda: HookClassifier(hpath))
    return stirrup, hooks


def release_extra():
    """Free the hook classifier after each photo (the stirrup model frees itself after predict)."""
    for m in (STIRRUP_MODEL, HOOKS):
        if m is not None:
            m.release()


def load_model():
    path = os.environ.get("MODEL_PATH")
    repo = os.environ.get("MODEL_REPO")
    if not path and repo:
        path = download(os.environ.get("MODEL_FILE", "best.onnx"))
    if not path:
        path = str(ROOT / "models" / "best.onnx")
    if not Path(path).exists():
        raise SystemExit(f"no model at {path}: set MODEL_PATH or MODEL_REPO")
    if path.endswith(".onnx"):
        from concrete_evidence.lazy import Lazy
        from concrete_evidence.onnx_seg import OnnxSeg
        # freed after each predict too, so only one model is ever in memory: the 512 MB server ran out with all three
        return Lazy(lambda: OnnxSeg(path), release_after=("predict",)), Path(path).name
    from ultralytics import YOLO  # .pt: only where PyTorch is installed
    return YOLO(path), Path(path).name


def parse_rename(text: str) -> dict:
    return dict(kv.strip().split("=", 1) for kv in text.split(",") if "=" in kv)


MODEL, MODEL_NAME = load_model()
RENAME = parse_rename(os.environ.get("CLASS_RENAME", ""))
STIRRUP_MODEL, HOOKS = load_extra()
STIRRUP_NAME = os.environ.get("STIRRUP_FILE", "best_s1024.onnx")
MODELS = {"weights": MODEL_NAME, "rename": RENAME,
          "stirrups": ((STIRRUP_NAME + " on " + STIRRUP_MODEL.url) if hasattr(STIRRUP_MODEL, "url")
                       else os.environ.get("STIRRUP_FILE")) if STIRRUP_MODEL else None,
          "hooks": os.environ.get("HOOK_FILE") if HOOKS else None}


def decode_image(image_b64: str) -> np.ndarray:
    if "," in image_b64[:100]:  # a "data:image/...;base64," prefix is allowed
        image_b64 = image_b64.split(",", 1)[1]
    img = cv2.imdecode(np.frombuffer(base64.b64decode(image_b64), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("not a JPEG or PNG image")
    return img


def run(img: np.ndarray, schedule_json: str, zone: str, face: str) -> dict:
    schedule = json.loads(schedule_json or "{}")  # check.run fills in the defaults itself
    if not schedule.get("bar_diameter_mm"):
        raise ValueError("the schedule needs bar_diameter_mm")
    light = None
    if os.environ.get("LIGHT_FIX") == "1":  # off by default: see concrete_evidence/light.py
        from concrete_evidence.light import fix_light
        img, light = fix_light(img)
    out = analyse(img, schedule, MODEL, zone=zone or None, face=face or None, rename=RENAME,
                  stirrup_model=STIRRUP_MODEL, hooks=HOOKS)
    if light:
        out["light"] = light
    # numbered markers on the photo, one per fix line (the first 3): the fix is shown where it is, not only listed
    out["annotated"] = mark_actions(out["annotated"], out["detections"], out["check"]["fixes"][:3],
                                    out["check"].get("fix_ids", [])[:3])
    release_extra()
    ok, jpg = cv2.imencode(".jpg", out.pop("annotated"), [cv2.IMWRITE_JPEG_QUALITY, 85])
    out["annotated_jpg_base64"] = base64.b64encode(jpg.tobytes()).decode()
    out["model"] = MODELS
    return out


# ---- For programs: base64 photo in, JSON out ---------------------------------
def predict(image_b64: str, schedule_json: str = "", zone: str = "end", face: str = "") -> dict:
    """Check one photo. image_b64: a base64 JPEG or PNG. schedule_json: the bar bending schedule
    (see live/schedule_example.json; empty = the example). zone: "end" or "middle". face: e.g. "A".
    Returns the check (faults, fixes, review status), detections with outlines, and the annotated photo."""
    try:
        return run(decode_image(image_b64), schedule_json or EXAMPLE_SCHEDULE, zone, face)
    except (ValueError, json.JSONDecodeError) as e:
        return {"error": str(e)}


MAX_VIEWS, MAX_SIDE = 5, 1600  # a guided walk-around: front, left, right, a corner (and one spare)


def predict_views(frames_json: str, schedule_json: str = "", zone: str = "end", face: str = "",
                  earlier_json: str = "[]") -> dict:
    """Check one cage from a guided walk-around (several frames). frames_json: a JSON list of
    {"image_b64", "view": "front"|"left"|"right"|"corner", "heading": compass degrees or null}.
    earlier_json: fingerprints of earlier checks' photos [{"dhash", "check_id", "element", "created_at"}].
    The front frame gets the full check; every frame a quality gate, a fingerprint and (with the hook classifier)
    a hook reading. Returns light (red/amber/green), up to 3 actions, the check, views, integrity flags and the
    annotated front photo."""
    from concrete_evidence.views import analyse_views
    try:
        frames = json.loads(frames_json or "[]")
        if not isinstance(frames, list) or not frames:
            raise ValueError("send at least one frame")
        if len(frames) > MAX_VIEWS:
            raise ValueError(f"at most {MAX_VIEWS} frames per check")
        decoded = []
        for f in frames:
            img = decode_image(f["image_b64"])
            k = MAX_SIDE / max(img.shape[:2])
            if k < 1:  # the server's memory: frames come in at phone size, the model needs far less
                img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
            decoded.append({"image": img, "view": f.get("view"), "heading": f.get("heading")})
        schedule = json.loads(schedule_json or EXAMPLE_SCHEDULE)
        if not schedule.get("bar_diameter_mm"):
            raise ValueError("the schedule needs bar_diameter_mm")
        out = analyse_views(decoded, schedule, MODEL, zone=zone or None, face=face or None, rename=RENAME,
                            earlier=json.loads(earlier_json or "[]"), stirrup_model=STIRRUP_MODEL, hooks=HOOKS)
        release_extra()
    except (ValueError, KeyError, json.JSONDecodeError) as e:
        return {"error": str(e)}
    ok, jpg = cv2.imencode(".jpg", out.pop("annotated"), [cv2.IMWRITE_JPEG_QUALITY, 85])
    out["annotated_jpg_base64"] = base64.b64encode(jpg.tobytes()).decode()
    out["model"] = {"weights": MODEL_NAME, "rename": RENAME}
    return out


# ---- For people: the web page --------------------------------------------------
def check_for_page(image, schedule_json, zone, face):
    if image is None:
        raise gr.Error("Upload a photo first.")
    try:
        out = run(cv2.cvtColor(image, cv2.COLOR_RGB2BGR), schedule_json, zone, face)
    except (ValueError, json.JSONDecodeError) as e:
        raise gr.Error(str(e)) from e
    jpg = cv2.imdecode(np.frombuffer(base64.b64decode(out.pop("annotated_jpg_base64")), np.uint8), cv2.IMREAD_COLOR)
    fixes = out["check"]["fixes"]
    text = "\n".join(f"- {f}" for f in fixes) or "- No faults found. A person still confirms before the pour."
    return cv2.cvtColor(jpg, cv2.COLOR_BGR2RGB), f"### To fix\n{text}", summary(out["check"]), out


with gr.Blocks(title="Concrete Evidence: rebar check") as demo:
    gr.Markdown("# Concrete Evidence: rebar check\nUpload a photo of one column face with the 4 markers in view. "
                f"Model: `{MODEL_NAME}`. Every result waits for a person to confirm it.")
    with gr.Row():
        with gr.Column():
            image_in = gr.Image(type="numpy", label="Photo")
            schedule_in = gr.Code(EXAMPLE_SCHEDULE, language="json", label="Bar bending schedule")
            with gr.Row():
                zone_in = gr.Dropdown(["end", "middle"], value="end", label="Column zone")
                face_in = gr.Textbox("A", label="Face")
            button = gr.Button("Check", variant="primary")
        with gr.Column():
            image_out = gr.Image(label="Outlines (red = named in a fault)")
            fixes_out = gr.Markdown()
            summary_out = gr.Textbox(label="All checks", lines=10)
            json_out = gr.JSON(label="Result")
    button.click(check_for_page, inputs=[image_in, schedule_in, zone_in, face_in],
                 outputs=[image_out, fixes_out, summary_out, json_out], api_visibility="private")
    gr.api(predict, api_name="predict")
    gr.api(predict_views, api_name="predict_views")

if __name__ == "__main__":
    # Render sets PORT; locally it is 7860
    demo.launch(server_name="0.0.0.0", server_port=int(os.environ.get("PORT", 7860)))
