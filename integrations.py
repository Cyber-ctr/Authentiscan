import re
from collections import Counter
from typing import Any

import requests


def detect_ai_content(text: str) -> dict:
    sentences = [sentence.strip() for sentence in re.split(r"(?<=[.!?])\s+", text) if sentence.strip()]
    words = re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)?", text.lower())
    if not words:
        return {"probability": 0.0, "label": "Insufficient data", "signals": []}

    sentence_lengths = [len(re.findall(r"[A-Za-z]+", sentence)) for sentence in sentences]
    average_sentence_length = sum(sentence_lengths) / max(len(sentence_lengths), 1)
    average_word_length = sum(len(word) for word in words) / len(words)
    unique_ratio = len(set(words)) / len(words)
    repetition = 1 - unique_ratio

    formal_phrases = (
        "in conclusion", "moreover", "furthermore", "it is important to note",
        "in today's", "in addition", "overall", "however",
    )
    formal_hits = sum(text.lower().count(phrase) for phrase in formal_phrases)
    repeated_words = sum(count - 1 for count in Counter(words).values() if count > 2)

    probability = (
        max(0, min(1, (average_sentence_length - 10) / 22)) * 25
        + max(0, min(1, (average_word_length - 4) / 3)) * 15
        + max(0, min(1, repetition * 4)) * 20
        + min(formal_hits * 8, 25)
        + min(repeated_words * 3, 15)
    )
    probability = round(max(0, min(100, probability)), 2)

    signals = []
    if average_sentence_length >= 18:
        signals.append("Long, consistently structured sentences")
    if average_word_length >= 5.2:
        signals.append("Formal vocabulary pattern")
    if repetition >= 0.28:
        signals.append("Repeated lexical pattern")
    if formal_hits:
        signals.append("Frequent transition phrases")

    if probability >= 65:
        label = "High AI likelihood"
    elif probability >= 35:
        label = "Moderate AI likelihood"
    else:
        label = "Low AI likelihood"

    return {
        "probability": probability,
        "label": label,
        "signals": signals,
        "disclaimer": "Heuristic signal only; not definitive authorship evidence.",
    }


def fetch_lms_submission(
    provider: str,
    base_url: str,
    token: str,
    course_id: str,
    assignment_id: str,
    submission_id: str,
) -> str:
    headers = {"Authorization": f"Bearer {token}"}
    provider = provider.lower()

    if provider == "canvas":
        url = (
            f"{base_url.rstrip('/')}/api/v1/courses/{course_id}/assignments/"
            f"{assignment_id}/submissions/{submission_id}"
        )
        response = requests.get(url, headers=headers, timeout=15)
        response.raise_for_status()
        payload = response.json()
        body = payload.get("body") or payload.get("submission_comments") or ""
        if isinstance(body, list):
            body = "\n".join(str(item.get("comment", "")) for item in body)
        return str(body)

    if provider == "moodle":
        url = f"{base_url.rstrip('/')}/webservice/rest/server.php"
        params = {
            "wstoken": token,
            "wsfunction": "mod_assign_get_submission_status",
            "moodlewsrestformat": "json",
            "assignid": assignment_id,
            "userid": submission_id,
        }
        response = requests.get(url, params=params, timeout=15)
        response.raise_for_status()
        payload = response.json()
        if payload.get("exception"):
            raise ValueError(payload.get("message", "Moodle request failed."))
        submission = payload.get("submission") or {}
        return str(submission.get("onlinetext") or submission.get("text") or "")

    raise ValueError("Supported LMS providers are canvas and moodle.")


def export_lms_score(
    provider: str,
    base_url: str,
    token: str,
    course_id: str,
    assignment_id: str,
    submission_id: str,
    score: float,
) -> dict[str, Any]:
    provider = provider.lower()
    if provider == "canvas":
        url = (
            f"{base_url.rstrip('/')}/api/v1/courses/{course_id}/assignments/"
            f"{assignment_id}/submissions/{submission_id}"
        )
        response = requests.put(
            url,
            headers={"Authorization": f"Bearer {token}"},
            json={"submission": {"posted_grade": score}},
            timeout=15,
        )
        response.raise_for_status()
        return {"provider": provider, "status": "exported", "score": score}

    if provider == "moodle":
        url = f"{base_url.rstrip('/')}/webservice/rest/server.php"
        params = {
            "wstoken": token,
            "wsfunction": "mod_assign_grader_gradingpage",
            "moodlewsrestformat": "json",
            "assignmentid": assignment_id,
            "userid": submission_id,
            "grade": score,
        }
        response = requests.post(url, data=params, timeout=15)
        response.raise_for_status()
        return {"provider": provider, "status": "exported", "score": score}

    raise ValueError("Supported LMS providers are canvas and moodle.")
