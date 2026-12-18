from fastapi import (
    FastAPI,
    Response,
    HTTPException,
    UploadFile,
    File,
    Request,
    Depends,
    BackgroundTasks,
    Security,
)
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from pydantic import BaseModel, EmailStr, field_validator

from sentence_transformers import SentenceTransformer, util
from bs4 import BeautifulSoup

from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded

from pathlib import Path
from urllib.parse import quote
from io import BytesIO
from typing import List

from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.pagesizes import letter

from docx import Document

from sqlalchemy.orm import Session

from database import engine, get_db, Base, ensure_schema
from models import CorpusDocument, RetentionSetting, ScanHistory, User
from auth import create_access_token, decode_access_token, hash_password, verify_password
from integrations import detect_ai_content, export_lms_score, fetch_lms_submission

import requests
import logging
import PyPDF2
import bleach
import magic
import uvicorn
import os
import re
import datetime
import html
import tempfile
import socket
import ipaddress
import zipfile
from xml.etree import ElementTree
from urllib.parse import urlparse

from striprtf.striprtf import rtf_to_text

# ---------------------------
# CONFIG
# ---------------------------

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

MAX_TEXT_LENGTH = 50000
MIN_TEXT_LENGTH = 10
MAX_FILE_SIZE = 5 * 1024 * 1024

MODEL_NAME = "paraphrase-MiniLM-L3-v2"
BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
LOGO_PATH = STATIC_DIR / "logo" / "logo.png"
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]

# ---------------------------
# APP
# ---------------------------

app = FastAPI()
Base.metadata.create_all(bind=engine)
ensure_schema()

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# ---------------------------
# RATE LIMITER
# ---------------------------

limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter

# ---------------------------
# CORS
# ---------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)

security = HTTPBearer(auto_error=False)


def get_current_user_optional(
    credentials: HTTPAuthorizationCredentials = Security(security),
    db: Session = Depends(get_db),
) -> User | None:
    if credentials is None:
        return None
    try:
        user_id = decode_access_token(credentials.credentials)
    except ValueError:
        return None
    return db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first()


def get_current_user(
    current_user: User | None = Depends(get_current_user_optional),
) -> User:
    if current_user is None:
        raise HTTPException(status_code=401, detail="Authentication required.")
    return current_user

# ---------------------------
# SECURITY HEADERS
# ---------------------------


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src https://fonts.gstatic.com;"
    )
    return response

# ---------------------------
# EXCEPTION HANDLERS
# ---------------------------


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request: Request, exc: RateLimitExceeded):
    logger.warning("Rate limit exceeded for %s: %s", request.url.path, exc)
    return JSONResponse(status_code=429, content={"detail": "Too many requests. Please slow down."})


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled error for %s: %s", request.url.path, exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error."})

# ---------------------------
# AI MODEL
# ---------------------------

model = None
db_embeddings = None

documents_db = [
    "Artificial intelligence is transforming education.",
    "Machine learning improves plagiarism detection systems.",
    "Natural language processing helps detect paraphrased content."
]


def get_model():
    global model
    if model is None:
        logger.info("Loading AI model...")
        model = SentenceTransformer(MODEL_NAME)
    return model


def get_db_embeddings():
    global db_embeddings
    if db_embeddings is None:
        model_instance = get_model()
        db_embeddings = model_instance.encode(documents_db, convert_to_tensor=True)
    return db_embeddings

# ---------------------------
# HELPERS
# ---------------------------


def sanitize_text(text: str) -> str:
    return bleach.clean(text, tags=[], strip=True)


def split_sentences(text: str) -> List[str]:
    sentences = re.split(r'(?<=[.!?])\s+', text)
    return [s.strip() for s in sentences if s.strip() and len(s.strip()) > 5]


def web_search(query: str) -> List[str]:
    try:
        encoded_query = quote(query)
        url = f"https://duckduckgo.com/html/?q={encoded_query}"
        headers = {"User-Agent": "Mozilla/5.0"}
        response = requests.get(url, headers=headers, timeout=5)
        response.raise_for_status()
        soup = BeautifulSoup(response.text, "html.parser")
        results = soup.find_all("a", class_="result__a")
        return [r.get_text() for r in results[:5]]
    except Exception as e:
        logger.warning(f"Web search failed: {e}")
        return []


def validate_external_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise HTTPException(status_code=400, detail="A valid HTTP or HTTPS URL is required.")
    try:
        addresses = {
            ipaddress.ip_address(address[4][0])
            for address in socket.getaddrinfo(parsed.hostname, None)
            if address[4] and address[4][0]
        }
    except OSError as exc:
        raise HTTPException(status_code=400, detail="Unable to resolve the source URL.") from exc
    if any(address.is_private or address.is_loopback or address.is_link_local for address in addresses):
        raise HTTPException(status_code=400, detail="Private or local URLs are not allowed.")

# ---------------------------
# FILE SECURITY
# ---------------------------


def validate_file(filename: str, file_bytes: bytes):
    allowed_extensions = {".pdf", ".docx", ".txt", ".rtf", ".html", ".htm", ".odt"}
    extension = os.path.splitext(filename)[1].lower()
    if extension not in allowed_extensions:
        raise HTTPException(status_code=400, detail="Invalid file type.")
    if len(file_bytes) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File too large.")
    mime = magic.from_buffer(file_bytes, mime=True)
    allowed_mimes = {
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "text/plain",
        "application/rtf",
        "text/rtf",
        "text/html",
        "application/xhtml+xml",
        "application/vnd.oasis.opendocument.text",
        "application/xml",
    }
    if mime not in allowed_mimes:
        raise HTTPException(status_code=400, detail="Suspicious file detected.")


def extract_file_text(filename: str, file_bytes: bytes) -> str:
    if filename.endswith(".pdf"):
        return extract_pdf_text(file_bytes)
    if filename.endswith(".docx"):
        return extract_docx_text(file_bytes)
    if filename.endswith(".txt"):
        try:
            return file_bytes.decode("utf-8", errors="strict")
        except UnicodeDecodeError as exc:
            raise HTTPException(
                status_code=400,
                detail="TXT files must use UTF-8 encoding.",
            ) from exc
    if filename.endswith(".rtf"):
        return rtf_to_text(file_bytes.decode("latin-1", errors="strict"))
    if filename.endswith((".html", ".htm")):
        soup = BeautifulSoup(file_bytes.decode("utf-8", errors="strict"), "html.parser")
        return soup.get_text("\n")
    if filename.endswith(".odt"):
        return extract_odt_text(file_bytes)
    raise HTTPException(status_code=400, detail="Unsupported file type")

# ---------------------------
# FILE EXTRACTION
# ---------------------------


def extract_pdf_text(file_bytes: bytes) -> str:
    try:
        text = ""
        reader = PyPDF2.PdfReader(BytesIO(file_bytes))
        for page in reader.pages:
            extracted = page.extract_text()
            if extracted:
                text += extracted + "\n"
        return text
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail="Unable to read this PDF file.",
        ) from exc


def extract_docx_text(file_bytes: bytes) -> str:
    try:
        text = ""
        doc = Document(BytesIO(file_bytes))
        for para in doc.paragraphs:
            text += para.text + "\n"
        return text
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail="Unable to read this DOCX file.",
        ) from exc


def extract_odt_text(file_bytes: bytes) -> str:
    path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".odt") as tmp:
            tmp.write(file_bytes)
            path = tmp.name
        with zipfile.ZipFile(path) as archive:
            content = archive.read("content.xml")
        root = ElementTree.fromstring(content)
        paragraphs = [
            "".join(element.itertext())
            for element in root.iter()
            if element.tag.endswith("}p")
        ]
        return "\n".join(paragraphs)
    except Exception as exc:
        if path is not None:
            try:
                os.remove(path)
            except OSError:
                pass
        raise HTTPException(status_code=400, detail="Unable to read this ODT file.") from exc
    finally:
        if path is not None and os.path.exists(path):
            try:
                os.remove(path)
            except OSError as exc:
                logger.warning("Unable to remove temporary ODT file %s: %s", path, exc)

# ---------------------------
# VALIDATION
# ---------------------------


class TextRequest(BaseModel):
    text: str

    @field_validator("text")
    @classmethod
    def validate_text(cls, v):
        if not v or not v.strip():
            raise ValueError("Text cannot be empty")
        v = v.strip()
        if len(v) < MIN_TEXT_LENGTH:
            raise ValueError("Text too short")
        if len(v) > MAX_TEXT_LENGTH:
            raise ValueError("Text too long")
        return v


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str
    full_name: str | None = None

    @field_validator("password")
    @classmethod
    def validate_password(cls, value):
        if len(value) < 8:
            raise ValueError("Password must be at least 8 characters.")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class RetentionRequest(BaseModel):
    days: int

    @field_validator("days")
    @classmethod
    def validate_days(cls, value):
        if value < 1 or value > 3650:
            raise ValueError("Retention must be between 1 and 3650 days.")
        return value


class CorpusRequest(BaseModel):
    title: str
    content: str
    source_url: str | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value):
        if len(value.strip()) < 2:
            raise ValueError("Title is required.")
        return value.strip()

    @field_validator("content")
    @classmethod
    def validate_content(cls, value):
        if len(value.strip()) < 20:
            raise ValueError("Corpus content must be at least 20 characters.")
        return value.strip()


class CorpusURLRequest(BaseModel):
    url: str


class LMSRequest(BaseModel):
    provider: str
    base_url: str
    token: str
    course_id: str
    assignment_id: str
    submission_id: str


class LMSExportRequest(LMSRequest):
    score: float

    @field_validator("score")
    @classmethod
    def validate_score(cls, value):
        if value < 0 or value > 100:
            raise ValueError("Score must be between 0 and 100.")
        return value

# ---------------------------
# ANALYSIS ENGINE
# ---------------------------


def analyze_text(text: str, db: Session | None = None) -> dict:
    text = sanitize_text(text)
    model_instance = get_model()
    db_embeds = get_db_embeddings()
    sentences = split_sentences(text)
    results = []
    web_matches = set()
    corpus_matches = set()
    corpus_docs = []
    if db is not None:
        corpus_docs = db.query(CorpusDocument).limit(500).all()
    corpus_embeddings = (
        model_instance.encode([document.content[:1500] for document in corpus_docs], convert_to_tensor=True)
        if corpus_docs else None
    )

    for sentence in sentences:
        emb = model_instance.encode(sentence, convert_to_tensor=True)
        scores = util.cos_sim(emb, db_embeds)
        max_score = float(scores.max())
        if corpus_embeddings is not None:
            corpus_scores = util.cos_sim(emb, corpus_embeddings)
            corpus_max = float(corpus_scores.max())
            if corpus_max > max_score:
                max_score = corpus_max
                corpus_index = int(corpus_scores.argmax())
                corpus_matches.add(corpus_docs[corpus_index].title)
        ai_score = max(0, min(100, max_score * 100))
        web_results = web_search(sentence)
        if web_results:
            web_matches.update(web_results)
        web_score = 20 if web_results else 0
        final_score = round((ai_score * 0.7) + (web_score * 0.3), 2)

        if final_score >= 75:
            status = "High similarity"
        elif final_score >= 40:
            status = "Moderate similarity"
        else:
            status = "Low similarity"

        results.append({
            "sentence": sentence,
            "ai_score": round(ai_score, 2),
            "web_score": web_score,
            "final_score": final_score,
            "status": status
        })

    overall = round(sum(r["final_score"] for r in results) / len(results), 2) if results else 0

    return {
        "overall_similarity": overall,
        "details": results,
        "web_sources": list(web_matches)[:8],
        "sentence_count": len(results),
        "corpus_sources": list(corpus_matches)[:8],
        "ai_generated": detect_ai_content(text),
    }


def save_scan(
    db: Session,
    text: str,
    result: dict,
    current_user: User | None,
    source_type: str,
) -> None:
    ai_generated = result.get("ai_generated") or {}
    scan_record = ScanHistory(
        submitted_text=text[:5000],
        overall_similarity=result.get("overall_similarity", 0),
        created_at=datetime.datetime.now(datetime.timezone.utc),
        user_id=current_user.id if current_user else None,
        ai_probability=ai_generated.get("probability"),
        ai_label=ai_generated.get("label"),
        source_type=source_type,
    )
    db.add(scan_record)
    db.commit()

# ---------------------------
# PDF REPORT
# ---------------------------


def generate_pdf_report(scan_result: dict) -> str:
    with tempfile.NamedTemporaryFile(delete=False, suffix=".pdf") as tmp:
        report_path = tmp.name

    doc = SimpleDocTemplate(report_path, pagesize=letter)
    styles = getSampleStyleSheet()
    elements = []

    elements.append(Image(str(LOGO_PATH), width=52, height=52))
    elements.append(Spacer(1, 10))

    title = Paragraph("<b>Authentiscan Plagiarism Report</b>", styles["Title"])
    elements.append(title)
    elements.append(Spacer(1, 20))

    overall = Paragraph(
        f"<b>Overall Similarity:</b> {html.escape(str(scan_result['overall_similarity']))}%",
        styles["BodyText"],
    )
    elements.append(overall)
    elements.append(Spacer(1, 15))

    ai_generated = scan_result.get("ai_generated") or {}
    ai_section = Paragraph(
        f"""
        <b>AI-content heuristic:</b> {html.escape(str(ai_generated.get('label', 'Unavailable')))}
        ({html.escape(str(ai_generated.get('probability', 0)))}%)<br/>
        <b>Note:</b> {html.escape(str(ai_generated.get('disclaimer', 'Heuristic signal only.')))}
        """,
        styles["BodyText"],
    )
    elements.append(ai_section)
    elements.append(Spacer(1, 15))

    for item in scan_result["details"]:
        safe_sentence = html.escape(str(item["sentence"]))
        safe_ai = html.escape(str(item["ai_score"]))
        safe_web = html.escape(str(item["web_score"]))
        safe_final = html.escape(str(item["final_score"]))
        safe_status = html.escape(str(item["status"]))

        paragraph = Paragraph(
            f"""
            <b>Sentence:</b> {safe_sentence}<br/>
            <b>AI Score:</b> {safe_ai}%<br/>
            <b>Web Score:</b> {safe_web}%<br/>
            <b>Final Score:</b> {safe_final}%<br/>
            <b>Status:</b> {safe_status}
            """,
            styles["BodyText"],
        )
        elements.append(paragraph)
        elements.append(Spacer(1, 15))

    doc.build(elements)
    return report_path


def remove_temp_file(file_path: str) -> None:
    try:
        os.remove(file_path)
    except OSError as exc:
        logger.warning(f"Failed to remove temporary report {file_path}: {exc}")

# ---------------------------
# ROUTES
# ---------------------------


@app.get("/")
def serve_frontend():
    frontend_path = BASE_DIR / "index.html"
    return FileResponse(frontend_path)


@app.get("/health")
def health():
    return {"status": "healthy"}


@app.get("/favicon.ico")
def favicon():
    return Response(status_code=204)


# ---------------------------
# AUTHENTICATION
# ---------------------------


@app.post("/auth/register")
def register(body: RegisterRequest, db: Session = Depends(get_db)):
    email = str(body.email).lower()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        email=email,
        password_hash=hash_password(body.password),
        full_name=body.full_name,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return {
        "access_token": create_access_token(user.id),
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "full_name": user.full_name},
    }


@app.post("/auth/login")
def login(body: LoginRequest, db: Session = Depends(get_db)):
    email = str(body.email).lower()
    user = db.query(User).filter(User.email == email).first()
    if user is None or not verify_password(body.password, user.password_hash) or not user.is_active:
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    return {
        "access_token": create_access_token(user.id),
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "full_name": user.full_name},
    }


@app.get("/auth/me")
def auth_me(current_user: User = Depends(get_current_user)):
    return {"id": current_user.id, "email": current_user.email, "full_name": current_user.full_name}


@app.delete("/auth/me")
def delete_account(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    db.query(ScanHistory).filter(ScanHistory.user_id == current_user.id).update(
        {ScanHistory.user_id: None},
        synchronize_session=False,
    )
    db.query(CorpusDocument).filter(CorpusDocument.user_id == current_user.id).update(
        {CorpusDocument.user_id: None},
        synchronize_session=False,
    )
    db.query(RetentionSetting).filter(RetentionSetting.user_id == current_user.id).delete()
    db.delete(current_user)
    db.commit()
    return {"detail": "Account deleted."}

# ---------------------------
# SCAN (text) ROUTE
# ---------------------------


@app.post("/scan")
@limiter.limit("10/minute")
def scan_text(
    request: Request,
    body: TextRequest,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
):
    """
    Analyze provided text, save a ScanHistory record, and return analysis result.
    """
    logger.debug("Received %s request for text scan", request.method)
    result = analyze_text(body.text, db=db)

    # create and persist scan record
    try:
        save_scan(db, body.text, result, current_user, "text")
    except Exception as e:
        logger.error(f"Failed to save scan record: {e}")
        db.rollback()
        # still return analysis result even if DB save fails
    return result

# ---------------------------
# FILE SCAN
# ---------------------------


@app.post("/upload")
@limiter.limit("10/minute")
async def upload_file(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
):
    logger.debug("Received %s request for file upload", request.method)
    filename = (file.filename or "").lower()
    file_bytes = await file.read(MAX_FILE_SIZE + 1)
    validate_file(filename, file_bytes)

    text = extract_file_text(filename, file_bytes)

    if not text.strip():
        raise HTTPException(status_code=400, detail="No readable text found")
    if len(text) > MAX_TEXT_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Extracted text exceeds the {MAX_TEXT_LENGTH}-character limit.",
        )

    result = analyze_text(text, db=db)

    try:
        save_scan(db, text, result, current_user, os.path.splitext(filename)[1].lstrip("."))
    except Exception as e:
        logger.error(f"Failed to save upload scan record: {e}")
        db.rollback()

    return result

# ---------------------------
# REPORT ROUTE
# ---------------------------


@app.post("/generate-report")
@limiter.limit("10/minute")
def generate_report(
    request: Request,
    body: TextRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    logger.debug("Received %s request for text report", request.method)
    result = analyze_text(body.text, db=db)
    pdf_path = generate_pdf_report(result)
    background_tasks.add_task(remove_temp_file, pdf_path)
    return FileResponse(
        pdf_path,
        media_type="application/pdf",
        filename="Authentiscan_Report.pdf",
        background=background_tasks,
    )


@app.post("/generate-report-upload")
@limiter.limit("10/minute")
async def generate_report_upload(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    logger.debug("Received %s request for file report", request.method)
    filename = (file.filename or "").lower()
    file_bytes = await file.read(MAX_FILE_SIZE + 1)
    validate_file(filename, file_bytes)

    text = extract_file_text(filename, file_bytes)
    if not text.strip():
        raise HTTPException(status_code=400, detail="No readable text found")
    if len(text) > MAX_TEXT_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Extracted text exceeds the {MAX_TEXT_LENGTH}-character limit.",
        )

    result = analyze_text(text, db=db)
    pdf_path = generate_pdf_report(result)
    background_tasks.add_task(remove_temp_file, pdf_path)
    return FileResponse(
        pdf_path,
        media_type="application/pdf",
        filename="Authentiscan_Report.pdf",
        background=background_tasks,
    )


# ---------------------------
# HISTORY ROUTE
# ---------------------------

@app.get("/history")
def get_history(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):

    scans = (
        db.query(ScanHistory)
        .filter(ScanHistory.user_id == current_user.id)
        .order_by(
            ScanHistory.created_at.desc()
        )
        .limit(50)
        .all()
    )

    return [
        {
            "id": scan.id,
            "overall_similarity": scan.overall_similarity,
            "created_at": scan.created_at.strftime(
                "%Y-%m-%d %H:%M:%S"
            ),
            "preview": (
                scan.submitted_text[:150] + "..."
                if len(scan.submitted_text) > 150
                else scan.submitted_text
            )
        }
        for scan in scans
    ]


@app.delete("/history/{scan_id}")
def delete_history(
    scan_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scan = (
        db.query(ScanHistory)
        .filter(ScanHistory.id == scan_id, ScanHistory.user_id == current_user.id)
        .first()
    )
    if scan is None:
        raise HTTPException(status_code=404, detail="Scan not found.")
    db.delete(scan)
    db.commit()
    return {"detail": "Scan deleted."}


@app.post("/history/retention")
def set_retention(
    body: RetentionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    setting = (
        db.query(RetentionSetting)
        .filter(RetentionSetting.user_id == current_user.id)
        .first()
    )
    if setting is None:
        setting = RetentionSetting(user_id=current_user.id, days=body.days)
        db.add(setting)
    else:
        setting.days = body.days
    db.commit()
    return {"days": body.days}


@app.post("/history/purge")
def purge_history(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    setting = (
        db.query(RetentionSetting)
        .filter(RetentionSetting.user_id == current_user.id)
        .first()
    )
    days = setting.days if setting else 90
    cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=days)
    deleted = (
        db.query(ScanHistory)
        .filter(ScanHistory.user_id == current_user.id, ScanHistory.created_at < cutoff)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": deleted, "retention_days": days}


# ---------------------------
# CORPUS
# ---------------------------


@app.post("/corpus")
def add_corpus_document(
    body: CorpusRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if body.source_url:
        validate_external_url(body.source_url)
    document = CorpusDocument(
        title=body.title,
        content=body.content,
        source_url=body.source_url,
        user_id=current_user.id,
    )
    db.add(document)
    db.commit()
    db.refresh(document)
    return {"id": document.id, "title": document.title}


@app.post("/corpus/import-url")
def import_corpus_url(
    body: CorpusURLRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    validate_external_url(body.url)
    try:
        response = requests.get(body.url, headers={"User-Agent": "Authentiscan/1.0"}, timeout=15)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail="Unable to retrieve the source URL.") from exc

    soup = BeautifulSoup(response.text, "html.parser")
    for element in soup(["script", "style", "nav", "footer"]):
        element.decompose()
    content = soup.get_text("\n")
    content = re.sub(r"\n{3,}", "\n\n", content).strip()
    title = soup.title.get_text(" ", strip=True) if soup.title else body.url
    if len(content) < 20:
        raise HTTPException(status_code=400, detail="The source did not contain enough readable text.")

    document = CorpusDocument(
        title=title[:300],
        content=content[:50000],
        source_url=body.url,
        user_id=current_user.id,
    )
    db.add(document)
    db.commit()
    db.refresh(document)
    return {"id": document.id, "title": document.title}


@app.get("/corpus/search")
def search_corpus(
    q: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    logger.debug("Corpus search requested by user %s", current_user.id)
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(status_code=400, detail="Search text is too short.")
    documents = db.query(CorpusDocument).limit(500).all()
    if not documents:
        return []
    model_instance = get_model()
    query_embedding = model_instance.encode(query, convert_to_tensor=True)
    document_embeddings = model_instance.encode(
        [document.content[:1500] for document in documents],
        convert_to_tensor=True,
    )
    scores = util.cos_sim(query_embedding, document_embeddings)[0]
    ranked = sorted(
        zip(documents, [float(score) for score in scores]),
        key=lambda item: item[1],
        reverse=True,
    )
    return [
        {
            "id": document.id,
            "title": document.title,
            "source_url": document.source_url,
            "score": round(score * 100, 2),
        }
        for document, score in ranked[:10]
    ]


# ---------------------------
# LMS INTEGRATIONS
# ---------------------------


@app.post("/lms/import")
def import_lms_submission(
    body: LMSRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        text = fetch_lms_submission(
            body.provider,
            body.base_url,
            body.token,
            body.course_id,
            body.assignment_id,
            body.submission_id,
        )
    except (requests.RequestException, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if len(text.strip()) < MIN_TEXT_LENGTH:
        raise HTTPException(status_code=400, detail="The LMS submission contains no readable text.")
    result = analyze_text(text, db=db)
    save_scan(db, text, result, current_user, f"lms-{body.provider.lower()}")
    return result


@app.post("/lms/export")
def export_lms_result(
    body: LMSExportRequest,
    current_user: User = Depends(get_current_user),
):
    logger.debug("LMS export requested by user %s", current_user.id)
    try:
        return export_lms_score(
            body.provider,
            body.base_url,
            body.token,
            body.course_id,
            body.assignment_id,
            body.submission_id,
            body.score,
        )
    except (requests.RequestException, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------
# ANALYTICS
# ---------------------------


@app.get("/analytics")
def get_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scans = db.query(ScanHistory).filter(ScanHistory.user_id == current_user.id).all()
    if not scans:
        return {
            "scan_count": 0,
            "average_similarity": 0,
            "highest_similarity": 0,
            "average_ai_probability": 0,
            "risk_distribution": {},
            "source_distribution": {},
        }

    risk_distribution = {}
    source_distribution = {}
    for scan in scans:
        risk = scan.ai_label or "Unknown"
        source = scan.source_type or "text"
        risk_distribution[risk] = risk_distribution.get(risk, 0) + 1
        source_distribution[source] = source_distribution.get(source, 0) + 1

    ai_values = [scan.ai_probability for scan in scans if scan.ai_probability is not None]
    return {
        "scan_count": len(scans),
        "average_similarity": round(sum(scan.overall_similarity for scan in scans) / len(scans), 2),
        "highest_similarity": round(max(scan.overall_similarity for scan in scans), 2),
        "average_ai_probability": round(sum(ai_values) / len(ai_values), 2) if ai_values else 0,
        "risk_distribution": risk_distribution,
        "source_distribution": source_distribution,
    }


# ---------------------------
# START SERVER
# ---------------------------


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 10000))
    uvicorn.run(app, host="0.0.0.0", port=port)
