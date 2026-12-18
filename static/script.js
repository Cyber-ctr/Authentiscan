document.addEventListener("DOMContentLoaded", initializeApp);

let reportMode = "text";
let toastTimer;

function initializeApp() {
  const heroStartButton = document.getElementById("hero-start-button");
  const modeTabs = document.querySelectorAll(".mode-tab");
  const textInput = document.getElementById("text");
  const fileInput = document.getElementById("fileInput");
  const scanButton = document.getElementById("scan-button");
  const reportButton = document.getElementById("report-button");
  const clearTextButton = document.getElementById("clear-text-button");
  const removeFileButton = document.getElementById("remove-file-button");
  const dropzone = document.getElementById("dropzone");

  heroStartButton?.addEventListener("click", () => {
    document.getElementById("scanner")?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => textInput?.focus(), 500);
  });

  modeTabs.forEach((tab) => {
    tab.addEventListener("click", () => setScannerMode(tab.dataset.mode));
  });

  textInput?.addEventListener("input", () => {
    updateCharacterCount();
    clearTextButton.hidden = textInput.value.length === 0;
  });

  clearTextButton?.addEventListener("click", () => {
    textInput.value = "";
    updateCharacterCount();
    clearTextButton.hidden = true;
    textInput.focus();
  });

  fileInput?.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) {
      displaySelectedFile(file);
    }
  });

  removeFileButton?.addEventListener("click", () => {
    fileInput.value = "";
    hideSelectedFile();
  });

  setupDropzone(dropzone, fileInput);

  scanButton?.addEventListener("click", scan);
  reportButton?.addEventListener("click", downloadReport);

  setupScrollEffects();
  updateCharacterCount();
  loadHistory();
}

function setScannerMode(mode) {
  reportMode = mode;

  document.querySelectorAll(".mode-tab").forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });

  document.querySelectorAll(".mode-panel").forEach((panel) => {
    const active = panel.id === (mode === "text" ? "text-panel" : "upload-panel");
    panel.classList.toggle("active", active);
    panel.hidden = !active;
  });

  const textInput = document.getElementById("text");
  if (mode === "text") {
    window.setTimeout(() => textInput?.focus(), 120);
  }
}

function updateCharacterCount() {
  const textInput = document.getElementById("text");
  const count = document.getElementById("char-count");
  if (textInput && count) {
    count.textContent = textInput.value.length.toLocaleString();
  }
}

function setupDropzone(dropzone, fileInput) {
  if (!dropzone || !fileInput) return;

  ["dragenter", "dragover"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("dragging");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("dragging");
    });
  });

  dropzone.addEventListener("drop", (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    const transfer = new DataTransfer();
    transfer.items.add(file);
    fileInput.files = transfer.files;
    displaySelectedFile(file);
  });
}

function displaySelectedFile(file) {
  const details = document.getElementById("file-details");
  const name = document.getElementById("file-name");
  const size = document.getElementById("file-size");
  const dropzone = document.getElementById("dropzone");

  if (!details || !name || !size || !dropzone) return;

  name.textContent = file.name;
  size.textContent = formatFileSize(file.size);
  details.hidden = false;
  dropzone.hidden = true;
}

function hideSelectedFile() {
  const details = document.getElementById("file-details");
  const dropzone = document.getElementById("dropzone");
  if (details) details.hidden = true;
  if (dropzone) dropzone.hidden = false;
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setupScrollEffects() {
  const header = document.getElementById("site-header");
  const revealElements = document.querySelectorAll(".reveal");
  const navLinks = document.querySelectorAll(".nav-links a");

  const updateHeader = () => header?.classList.toggle("scrolled", window.scrollY > 24);
  updateHeader();
  window.addEventListener("scroll", updateHeader, { passive: true });

  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });

    revealElements.forEach((element) => revealObserver.observe(element));

    const sectionObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        navLinks.forEach((link) => {
          link.classList.toggle("active", link.getAttribute("href") === `#${entry.target.id}`);
        });
      });
    }, { rootMargin: "-35% 0px -55% 0px" });

    ["scanner", "results", "how-it-works", "history"].forEach((id) => {
      const section = document.getElementById(id);
      if (section) sectionObserver.observe(section);
    });
  } else {
    revealElements.forEach((element) => element.classList.add("visible"));
  }
}

function setLoadingState(isLoading) {
  const button = document.getElementById("scan-button");
  const loading = document.getElementById("loading");
  const label = button?.querySelector(".button-label");

  button?.classList.toggle("loading", isLoading);
  if (button) button.disabled = isLoading;
  if (loading) loading.hidden = !isLoading;
  if (label) label.textContent = isLoading ? "Analyzing..." : "Run similarity scan";
}

async function scan() {
  const textInput = document.getElementById("text");
  const fileInput = document.getElementById("fileInput");
  const resultDiv = document.getElementById("result");
  const reportButton = document.getElementById("report-button");

  if (!textInput || !fileInput || !resultDiv) return;

  setLoadingState(true);
  resultDiv.innerHTML = '<div class="empty-result"><div class="empty-result-icon"><span class="button-spinner" style="display:block"></span></div><div><h3>Analyzing your content</h3><p>Comparing sentences and checking available similarity signals...</p></div></div>';
  if (reportButton) {
    reportButton.hidden = true;
    reportButton.disabled = true;
  }

  try {
    let response;
    let requestMode = reportMode;

    if (requestMode === "file") {
      const file = fileInput.files?.[0];
      validateFile(file);
      const formData = new FormData();
      formData.append("file", file);
      response = await fetch("/upload", { method: "POST", body: formData });
      reportMode = "file";
    } else {
      const text = textInput.value.trim();
      validateText(text);
      response = await fetch("/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      reportMode = "text";
    }

    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "The scan could not be completed.");

    renderResults(data);
    await loadHistory();

    if (reportButton) {
      reportButton.hidden = false;
      reportButton.disabled = false;
    }
  } catch (error) {
    renderError(error.message);
  } finally {
    setLoadingState(false);
  }
}

function validateText(text) {
  if (!text) throw new Error("Please paste text or switch to upload mode.");
  if (text.length < 10) throw new Error("Please add at least 10 characters.");
  if (text.length > 50000) throw new Error("Please keep the text under 50,000 characters.");
}

function validateFile(file) {
  if (!file) throw new Error("Choose a document before running the scan.");

  const extension = file.name.toLowerCase().split(".").pop();
  const allowedExtensions = ["pdf", "docx", "txt"];
  const allowedTypes = [
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
  ];

  if (!allowedExtensions.includes(extension) || (file.type && !allowedTypes.includes(file.type))) {
    throw new Error("Choose a PDF, DOCX, or TXT document.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("The selected file exceeds the 5 MB limit.");
  }
}

async function parseResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  return { detail: await response.text() || "Unexpected server response." };
}

function renderResults(data) {
  const resultDiv = document.getElementById("result");
  if (!resultDiv) return;

  const score = Math.max(0, Math.min(100, Number(data.overall_similarity) || 0));
  const category = getScoreCategory(score);
  const details = Array.isArray(data.details) ? data.details : [];
  const sources = Array.isArray(data.web_sources) ? data.web_sources : [];

  const detailHtml = details.map((detail) => {
    const detailScore = Math.max(0, Math.min(100, Number(detail.final_score) || 0));
    const detailCategory = getScoreCategory(detailScore);
    return `
      <article class="detail-card" style="--detail-color:${detailCategory.color}">
        <div class="detail-card-head">
          <span>${escapeHTML(detailCategory.label)}</span>
          <strong>${escapeHTML(detailScore.toFixed(1))}%</strong>
        </div>
        <p>${escapeHTML(detail.sentence)}</p>
        <div class="detail-scores">
          <span>AI ${escapeHTML(Number(detail.ai_score || 0).toFixed(1))}%</span>
          <span>Web ${escapeHTML(Number(detail.web_score || 0).toFixed(1))}%</span>
        </div>
      </article>
    `;
  }).join("");

  const sourceHtml = sources.length
    ? sources.map((source) => `<p>${escapeHTML(source)}</p>`).join("")
    : "<p>No web sources were detected for this scan.</p>";

  resultDiv.innerHTML = `
    <div class="result-summary reveal visible">
      <div class="score-gauge" style="--score:${score};--gauge-color:${category.color}">
        <div class="score-gauge-inner">
          <strong>${score.toFixed(1)}%</strong>
          <span>Similarity</span>
        </div>
      </div>
      <div class="summary-copy">
        <h3>${category.summary}</h3>
        <p>${category.description}</p>
        <div class="summary-meta">
          <span class="summary-chip">${escapeHTML(data.sentence_count || details.length)} sentences analyzed</span>
          <span class="summary-chip">${sources.length} web source${sources.length === 1 ? "" : "s"}</span>
          <span class="summary-chip">${category.label} signal</span>
        </div>
      </div>
    </div>
    ${details.length ? `<div class="detail-grid">${detailHtml}</div>` : ""}
    <div class="sources-card">
      <h3>Detected web sources</h3>
      ${sourceHtml}
    </div>
  `;

  document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function getScoreCategory(score) {
  if (score >= 75) {
    return {
      label: "High",
      color: "#fb7185",
      summary: "High similarity detected",
      description: "This scan shows strong similarity signals. Review the highlighted sentences and verify the original sources before drawing conclusions.",
    };
  }
  if (score >= 40) {
    return {
      label: "Moderate",
      color: "#fbbf24",
      summary: "Moderate similarity detected",
      description: "Some sections may need closer review. Compare the sentence-level results with your intended wording and source material.",
    };
  }
  return {
    label: "Low",
    color: "#34d399",
    summary: "Low similarity detected",
    description: "The current scan shows limited similarity signals. Continue to use your own judgment and review any listed source matches.",
  };
}

function renderError(message) {
  const resultDiv = document.getElementById("result");
  if (!resultDiv) return;
  resultDiv.innerHTML = `
    <div class="error-result">
      <h3>We could not complete this scan</h3>
      <p>${escapeHTML(message || "Please check your input and try again.")}</p>
    </div>
  `;
}

async function downloadReport() {
  const reportButton = document.getElementById("report-button");
  const textInput = document.getElementById("text");
  const fileInput = document.getElementById("fileInput");

  if (!textInput || !fileInput) return;

  try {
    reportButton.disabled = true;
    reportButton.textContent = "Preparing report...";

    let response;
    if (reportMode === "file") {
      const file = fileInput.files?.[0];
      validateFile(file);
      const formData = new FormData();
      formData.append("file", file);
      response = await fetch("/generate-report-upload", { method: "POST", body: formData });
    } else {
      const text = textInput.value.trim();
      validateText(text);
      response = await fetch("/generate-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
    }

    if (!response.ok) {
      const error = await parseResponse(response);
      throw new Error(error.detail || "The report could not be generated.");
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "Authentiscan_Report.pdf";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    showToast(error.message);
  } finally {
    reportButton.disabled = false;
    reportButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v5h5M10 13h5M10 17h5"/></svg> Download report';
  }
}

async function loadHistory() {
  const container = document.getElementById("history-container");
  if (!container) return;

  try {
    const response = await fetch("/history");
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "History is unavailable.");
    if (!Array.isArray(data) || data.length === 0) {
      container.innerHTML = '<div class="history-empty">No scans have been recorded yet.</div>';
      return;
    }

    container.innerHTML = data.slice(0, 6).map((scan) => {
      const score = Math.max(0, Math.min(100, Number(scan.overall_similarity) || 0));
      const category = getScoreCategory(score);
      return `
        <article class="history-card">
          <div class="history-card-head">
            <strong>${score.toFixed(1)}%</strong>
            <span style="color:${category.color}">${category.label}</span>
          </div>
          <p>${escapeHTML(scan.preview)}</p>
          <time>${escapeHTML(scan.created_at)}</time>
        </article>
      `;
    }).join("");
  } catch (error) {
    container.innerHTML = '<div class="history-empty">Recent scan history could not be loaded.</div>';
  }
}

function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;

  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 4200);
}

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
