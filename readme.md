# Authentiscan 🚀

<p align="center">
  <img src="static/logo/logo.svg" alt="Authentiscan brand mark" width="120" />
</p>

## AI-Powered Plagiarism Detection for Academic & Professional Integrity

---

## 📌 Overview

Authentiscan is an AI-driven plagiarism detection platform designed to identify both direct copying and subtle paraphrasing in written content. Built using modern NLP techniques, it provides fast, accurate, and user-friendly similarity analysis for students, educators, and professionals.

This project represents the **MVP (Minimum Viable Product)** of a scalable SaaS platform aimed at transforming academic integrity and content authenticity.

---

## ✨ Features

* 🔍 **Semantic Similarity Detection**
  Detects paraphrased and reworded content using transformer-based embeddings.

* ⚡ **Fast Analysis**
  Returns results in seconds with lightweight AI models.

* 🧠 **Sentence-Level Breakdown**
  Provides similarity scores for each sentence.

* 🌐 **Basic Web Source Matching**
  Retrieves possible related content from online search results.

* 🎨 **Simple Web Interface**
  Clean UI with color-coded similarity indicators (High, Medium, Low).

* 📎 **File Upload Support**
  Upload PDF, DOCX, TXT, RTF, HTML, HTM, or ODT documents.

* 🗄️ **Scan History**
  Stores private, per-user scan summaries in SQLite or PostgreSQL.

* 🔐 **Account Authentication**
  Register and sign in with secure password hashing and JWT sessions.

* 🤖 **AI-Content Signal**
  Adds an explainable heuristic likelihood label to every analysis.

* 📚 **Corpus Integration**
  Import web sources into a private corpus and search them semantically.

* 🔗 **LMS Adapters**
  Import Canvas and Moodle submissions and export similarity scores.

* 📈 **Analytics Dashboard**
  Review scan totals, similarity trends, AI signals, and source distribution.

---

## 🏗️ Architecture

Authentiscan follows a simple client-server architecture:

* **Frontend**: HTML, CSS, JavaScript
* **Backend**: Python (FastAPI)
* **AI Engine**: Sentence Transformers (NLP embeddings)
* **Deployment**: Cloud-hosted (e.g., Render)

---

## 🧰 Tech Stack

* **Backend Framework**: FastAPI
* **AI/NLP**: Sentence Transformers (Hugging Face)
* **Language**: Python
* **Frontend**: HTML, CSS, JavaScript
* **Deployment**: Render / Cloud platforms
* **Libraries**:

  * fastapi
  * uvicorn
  * sentence-transformers
  * torch
  * requests
  * beautifulsoup4
  * python-jose
  * passlib
  * odfpy
  * striprtf

---

## ⚙️ Installation & Setup

### 1. Open the local workspace

This project is available locally at:

```bash
cd "c:\Users\PRINCE_E.K.E.N.U\Desktop\Authentiscan"
```

If you are working from a cloned repo, use the repo root instead.

### 2. Create a virtual environment (optional but recommended)

```bash
python -m venv .venv
.venv\Scripts\Activate.ps1
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Run the backend server

```bash
python -m uvicorn main:app --reload --host 0.0.0.0 --port 10000
```

Optional environment variables:

```bash
DATABASE_URL=sqlite:///./authentiscan.db
JWT_SECRET=replace-with-a-long-random-secret
ALLOWED_ORIGINS=http://localhost:10000
```

Then open your browser at:

```bash
http://localhost:10000
```

If you are using the provided virtual environment, activate it first:

```bash
.\.venv\Scripts\Activate.ps1
```

## 🚀 Usage

1. Paste or type text into the input box
2. Click **Scan**
3. View:

   * Overall similarity score
   * Sentence-level analysis
   * Detected similarity levels
   * Possible web matches

---

## 📊 Example Output

* **Overall Similarity**: 68%
* Sentence Breakdown:

  * “AI is transforming education” → 82% (High)
  * “Students benefit from new tools” → 35% (Low)

---

## ⚠️ Limitations (MVP)

* Uses a **small internal semantic reference dataset**
* Web matching depends on third-party search results and is not fully reliable
* Institutional SSO and federated identity are not included
* Not production-grade accuracy or legal evidence

---

## ✅ Implemented Roadmap

* 📂 **Expanded file parsing**
  PDF, DOCX, TXT, RTF, HTML, HTM, and ODT extraction is supported.

* 🧑‍💻 **Authentication**
  `/auth/register`, `/auth/login`, `/auth/me`, and account deletion are available.

* 🗄️ **Per-user history and retention**
  Authenticated scans are isolated by user. `/history/retention` sets a policy and `/history/purge` removes expired scans.

* 🌍 **Corpus integration**
  `/corpus` and `/corpus/import-url` add private reference documents; `/corpus/search` ranks them semantically.

* 🤖 **AI-generated content signal**
  Each scan includes a heuristic AI-likelihood probability, label, and explanation. It is not definitive authorship evidence.

* 🔗 **LMS integrations**
  `/lms/import` supports Canvas and Moodle submission retrieval; `/lms/export` sends a score back to the selected provider.

* 📈 **Analytics dashboard**
  `/analytics` provides scan counts, similarity averages, AI signal averages, and source/risk distribution.

### API overview

| Endpoint | Purpose |
|---|---|
| `POST /auth/register` | Create an account and receive a JWT |
| `POST /auth/login` | Sign in and receive a JWT |
| `GET /auth/me` | Read the current account |
| `POST /scan` | Analyze pasted text |
| `POST /upload` | Analyze an uploaded document |
| `GET /history` | Read authenticated scan history |
| `POST /history/retention` | Set scan retention days |
| `POST /history/purge` | Purge expired scans |
| `POST /corpus` | Add corpus content |
| `POST /corpus/import-url` | Import a web page into the corpus |
| `GET /corpus/search?q=...` | Search the corpus semantically |
| `POST /lms/import` | Import a Canvas or Moodle submission |
| `POST /lms/export` | Export a score to Canvas or Moodle |
| `GET /analytics` | Read authenticated analytics |

---

## 🎯 Vision

To evolve Authentiscan into a **global AI-powered academic integrity platform**, offering:

* Real-time plagiarism detection
* Cross-language analysis
* Institutional analytics
* Secure and privacy-first infrastructure

---

## 🤝 Contributing

This is an early-stage project. Contributions, feedback, and suggestions are welcome.

---

## 📄 License

This project is currently unlicensed (for development and testing purposes). A proper license will be added in future releases.

---

## 👤 Author

**EKENU STEVE MBAH**
**B-Tech in Software Engineering**
Founder, Authentiscan

---

## 💡 Final Note

Authentiscan is not just a plagiarism checker—
it is the foundation of a next-generation **AI integrity ecosystem**.
