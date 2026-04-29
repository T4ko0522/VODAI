"""List available Speech-to-Text v2 models across regions."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from google.cloud.speech_v2 import SpeechClient  # noqa: E402
from google.cloud.speech_v2.types import ListRecognizersRequest  # noqa: E402
from google.oauth2 import service_account  # noqa: E402

_CREDS_PATH = os.environ["GOOGLE_APPLICATION_CREDENTIALS"]
_PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT") or json.loads(
    Path(_CREDS_PATH).read_text(encoding="utf-8")
)["project_id"]


def probe(location: str) -> None:
    creds = service_account.Credentials.from_service_account_file(_CREDS_PATH)
    endpoint = (
        "speech.googleapis.com" if location == "global" else f"{location}-speech.googleapis.com"
    )
    client = SpeechClient(credentials=creds, client_options={"api_endpoint": endpoint})
    parent = f"projects/{_PROJECT}/locations/{location}"

    # List recognizers (usually empty if you don't create any)
    try:
        recogs = list(client.list_recognizers(request=ListRecognizersRequest(parent=parent)))
        print(f"[{location}] recognizers: {len(recogs)}")
    except Exception as exc:
        print(f"[{location}] list_recognizers FAILED: {exc}")

    # Try a few model names via a dry Recognize to see which exist
    from google.cloud.speech_v2.types import (
        AutoDetectDecodingConfig,
        RecognitionConfig,
        RecognizeRequest,
    )

    recognizer = f"projects/{_PROJECT}/locations/{location}/recognizers/_"
    models_to_try = ["chirp_3", "chirp_2", "chirp", "long", "short", "telephony", "latest_long"]
    for model in models_to_try:
        cfg = RecognitionConfig(
            auto_decoding_config=AutoDetectDecodingConfig(),
            language_codes=["ja-JP"],
            model=model,
        )
        req = RecognizeRequest(recognizer=recognizer, config=cfg, content=b"\x00" * 32)
        try:
            client.recognize(request=req)
            print(f"[{location}] {model}: OK (accepted)")
        except Exception as exc:
            msg = str(exc).splitlines()[0]
            print(f"[{location}] {model}: {msg[:140]}")


if __name__ == "__main__":
    for loc in ["global", "us-central1", "us-east1", "europe-west4", "asia-southeast1"]:
        probe(loc)
        print()
