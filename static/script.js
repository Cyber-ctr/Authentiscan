document.addEventListener("DOMContentLoaded", initializeApp);

let reportMode = "text";
let toastTimer;
let authMode = "login";
let authToken = localStorage.getItem("authentiscan_token");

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
  const authButton = document.getElementById("auth-button");
  const authModal = document.getElementById("auth-modal");
  const authForm = document.getElementById("auth-form");
  const authLogout = document.getElementById("auth-logout");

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
  authButton?.addEventListener("click", openAuthModal);
  document.querySelectorAll("[data-close-auth]").forEach((element) => {
    element.addEventListener("click", closeAuthModal);
  });
  document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
    tab.addEventListener("click", () => setAuthMode(tab.dataset.authMode));
  });
  authForm?.addEventListener("submit", submitAuth);
  authLogout?.addEventListener("click", logout);
  document.getElementById("retention-button")?.addEventListener("click", saveRetention);
  document.getElementById("retention-purge-button")?.addEventListener("click", purgeHistory);
  document.getElementById("corpus-form")?.addEventListener("submit", importCorpus);
  document.getElementById("corpus-search-form")?.addEventListener("submit", searchCorpus);
  document.getElementById("lms-form")?.addEventListener("submit", importLmsSubmission);
  document.getElementById("lms-export-form")?.addEventListener("submit", exportLmsResult);

  setupScrollEffects();
  updateCharacterCount();
  updateAuthUI();
  loadHistory();
  loadAnalytics();
}

function authHeaders() {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

function openAuthModal() {
  const modal = document.getElementById("auth-modal");
  if (modal) {
    modal.hidden = false;
    document.body.style.overflow = "hidden";
  }
  updateAuthUI();
}

function closeAuthModal() {
  const modal = document.getElementById("auth-modal");
  if (modal) modal.hidden = true;
  document.body.style.overflow = "";
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.authMode === mode);
  });

  const nameInput = document.getElementById("auth-name");
  const nameLabel = document.getElementById("auth-name-label");
  const submit = document.getElementById("auth-submit");
  const title = document.getElementById("auth-title");
  const isRegister = mode === "register";
  if (nameInput) {
    nameInput.hidden = !isRegister;
    nameInput.required = isRegister;
  }
  if (nameLabel) nameLabel.hidden = !isRegister;
  if (submit) submit.textContent = isRegister ? "Create account" : "Sign in";
  if (title) title.textContent = isRegister ? "Create your account" : "Sign in to Authentiscan";
}

function updateAuthUI() {
  const authButton = document.getElementById("auth-button");
  const authForm = document.getElementById("auth-form");
  const authLogout = document.getElementById("auth-logout");
  if (authButton) authButton.firstChild.textContent = authToken ? "Account " : "Sign in ";
  if (authForm) authForm.hidden = Boolean(authToken);
  if (authLogout) authLogout.hidden = !authToken;
}

async function submitAuth(event) {
  event.preventDefault();
  const email = document.getElementById("auth-email")?.value.trim();
  const password = document.getElementById("auth-password")?.value;
  const fullName = document.getElementById("auth-name")?.value.trim();
  const endpoint = authMode === "register" ? "/auth/register" : "/auth/login";
  const payload = { email, password };
  if (authMode === "register") payload.full_name = fullName || null;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "Authentication failed.");

    authToken = data.access_token;
    localStorage.setItem("authentiscan_token", authToken);
    updateAuthUI();
    closeAuthModal();
    showToast(authMode === "register" ? "Account created." : "Signed in.");
    await Promise.all([loadHistory(), loadAnalytics()]);
  } catch (error) {
    showToast(error.message);
  }
}

function logout() {
  authToken = null;
  localStorage.removeItem("authentiscan_token");
  updateAuthUI();
  closeAuthModal();
  loadHistory();
  loadAnalytics();
  showToast("Signed out.");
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
      response = await fetch("/upload", {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      reportMode = "file";
    } else {
      const text = textInput.value.trim();
      validateText(text);
      response = await fetch("/scan", {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      reportMode = "text";
    }

    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "The scan could not be completed.");

    renderResults(data);
    await Promise.all([loadHistory(), loadAnalytics()]);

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
  const allowedExtensions = ["pdf", "docx", "txt", "rtf", "html", "htm", "odt"];
  const allowedTypes = [
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "application/rtf",
    "text/rtf",
    "text/html",
    "application/xhtml+xml",
    "application/vnd.oasis.opendocument.text",
    "application/xml",
  ];

  if (!allowedExtensions.includes(extension) || (file.type && !allowedTypes.includes(file.type))) {
    throw new Error("Choose a PDF, DOCX, TXT, RTF, HTML, or ODT document.");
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
  const corpusSources = Array.isArray(data.corpus_sources) ? data.corpus_sources : [];
  const aiGenerated = data.ai_generated || {};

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

  const allSources = [...sources, ...corpusSources];
  const sourceHtml = allSources.length
    ? allSources.map((source) => `<p>${escapeHTML(source)}</p>`).join("")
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
          <span class="summary-chip">${allSources.length} source${allSources.length === 1 ? "" : "s"}</span>
          <span class="summary-chip">${category.label} signal</span>
          <span class="summary-chip">${escapeHTML(aiGenerated.label || "AI signal unavailable")}</span>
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
      response = await fetch("/generate-report-upload", {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
    } else {
      const text = textInput.value.trim();
      validateText(text);
      response = await fetch("/generate-report", {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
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
    if (!authToken) {
      container.innerHTML = '<div class="history-empty">Sign in to view and manage private scan history.</div>';
      return;
    }
    const response = await fetch("/history", { headers: authHeaders() });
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
          <button class="history-delete" type="button" data-delete-history="${scan.id}">Delete</button>
        </article>
      `;
    }).join("");
    container.querySelectorAll("[data-delete-history]").forEach((button) => {
      button.addEventListener("click", () => deleteHistory(button.dataset.deleteHistory));
    });
  } catch (error) {
    container.innerHTML = '<div class="history-empty">Recent scan history could not be loaded.</div>';
  }
}

async function deleteHistory(scanId) {
  try {
    const response = await fetch(`/history/${scanId}`, {
      method: "DELETE",
      headers: authHeaders(),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "Unable to delete scan.");
    await Promise.all([loadHistory(), loadAnalytics()]);
  } catch (error) {
    showToast(error.message);
  }
}

async function loadAnalytics() {
  const count = document.getElementById("analytics-count");
  const average = document.getElementById("analytics-average");
  const highest = document.getElementById("analytics-highest");
  const ai = document.getElementById("analytics-ai");
  const distribution = document.getElementById("source-distribution");

  if (!authToken) {
    if (count) count.textContent = "—";
    if (average) average.textContent = "—";
    if (highest) highest.textContent = "—";
    if (ai) ai.textContent = "—";
    if (distribution) distribution.textContent = "Sign in to view your data.";
    return;
  }

  try {
    const response = await fetch("/analytics", { headers: authHeaders() });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "Analytics unavailable.");
    if (count) count.textContent = data.scan_count;
    if (average) average.textContent = `${data.average_similarity}%`;
    if (highest) highest.textContent = `${data.highest_similarity}%`;
    if (ai) ai.textContent = `${data.average_ai_probability}%`;
    if (distribution) {
      const rows = Object.entries(data.source_distribution || {});
      distribution.innerHTML = rows.length
        ? rows.map(([name, value]) => `<div class="distribution-row"><span>${escapeHTML(name)}</span><strong>${value}</strong></div>`).join("")
        : "No scan sources recorded.";
    }
  } catch (error) {
    showToast(error.message);
  }
}

async function saveRetention() {
  const input = document.getElementById("retention-days");
  if (!authToken) {
    showToast("Sign in to manage retention.");
    openAuthModal();
    return;
  }
  try {
    const response = await fetch("/history/retention", {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ days: Number(input.value) }),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "Unable to save retention.");
    showToast(`Retention set to ${data.days} days.`);
  } catch (error) {
    showToast(error.message);
  }
}

async function purgeHistory() {
  if (!authToken) {
    showToast("Sign in to purge history.");
    openAuthModal();
    return;
  }
  try {
    const response = await fetch("/history/purge", {
      method: "POST",
      headers: authHeaders(),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "Unable to purge history.");
    showToast(`${data.deleted} expired scan${data.deleted === 1 ? "" : "s"} removed.`);
    await Promise.all([loadHistory(), loadAnalytics()]);
  } catch (error) {
    showToast(error.message);
  }
}

async function importCorpus(event) {
  event.preventDefault();
  if (!authToken) {
    showToast("Sign in to import corpus sources.");
    openAuthModal();
    return;
  }
  const url = document.getElementById("corpus-url")?.value;
  try {
    const response = await fetch("/corpus/import-url", {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "Unable to import source.");
    document.getElementById("corpus-results").innerHTML =
      `<div class="integration-result"><strong>${escapeHTML(data.title)}</strong><span>Source imported successfully.</span></div>`;
  } catch (error) {
    showToast(error.message);
  }
}

async function searchCorpus(event) {
  event.preventDefault();
  if (!authToken) {
    showToast("Sign in to search the corpus.");
    openAuthModal();
    return;
  }
  const query = document.getElementById("corpus-query")?.value.trim();
  try {
    const response = await fetch(`/corpus/search?q=${encodeURIComponent(query)}`, {
      headers: authHeaders(),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "Corpus search failed.");
    document.getElementById("corpus-results").innerHTML = data.length
      ? data.map((item) => `<div class="integration-result"><strong>${escapeHTML(item.title)}</strong><span>${item.score}% match</span></div>`).join("")
      : '<div class="integration-result">No matching corpus documents found.</div>';
  } catch (error) {
    showToast(error.message);
  }
}

async function importLmsSubmission(event) {
  event.preventDefault();
  if (!authToken) {
    showToast("Sign in to use LMS integrations.");
    openAuthModal();
    return;
  }
  const payload = {
    provider: document.getElementById("lms-provider").value,
    base_url: document.getElementById("lms-url").value,
    token: document.getElementById("lms-token").value,
    course_id: document.getElementById("lms-course").value,
    assignment_id: document.getElementById("lms-assignment").value,
    submission_id: document.getElementById("lms-submission").value,
  };
  try {
    const response = await fetch("/lms/import", {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "LMS import failed.");
    renderResults(data);
    await Promise.all([loadHistory(), loadAnalytics()]);
  } catch (error) {
    showToast(error.message);
  }
}

async function exportLmsResult(event) {
  event.preventDefault();
  if (!authToken) {
    showToast("Sign in to export LMS scores.");
    openAuthModal();
    return;
  }
  const payload = {
    provider: document.getElementById("lms-provider").value,
    base_url: document.getElementById("lms-url").value,
    token: document.getElementById("lms-token").value,
    course_id: document.getElementById("lms-course").value,
    assignment_id: document.getElementById("lms-assignment").value,
    submission_id: document.getElementById("lms-submission").value,
    score: Number(document.getElementById("lms-export-score").value),
  };
  try {
    const response = await fetch("/lms/export", {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await parseResponse(response);
    if (!response.ok) throw new Error(data.detail || "LMS export failed.");
    showToast(`Score exported to ${data.provider}.`);
  } catch (error) {
    showToast(error.message);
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
