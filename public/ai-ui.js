
/* =========================================================
   ClearSync AI front-end layer. Loaded AFTER script.js.
   It only adds to the existing pages (no changes to script.js):
     - floating AI chat assistant for students
     - notification bell on the student dashboard
     - AI document pre-check inside the Submit Document modal
     - AI suggestion panel inside the Review Submission modal
     - Urgent / Delayed badges on the office dashboard
     - "Manage Office Requirements" editor on the Administrator dashboard
   Every AI output is advisory; signatories decide.
   ========================================================= */
(() => {
    "use strict";
 
    const $ = id => document.getElementById(id);
 
    async function aiApi(path, options) {
        const res = await fetch(`/api${path}`, options);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Request failed.");
        return data;
    }
    const aiPost = (path, body) => aiApi(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
 
    /* ---------- styles ---------- */
    const style = document.createElement("style");
    style.textContent = `
        #aiChatToggle { position: fixed; right: 22px; bottom: 22px; z-index: 40; display: none;
            height: 52px; padding: 0 22px; border: 0; border-radius: 26px; background: var(--green);
            color: #fff; font-weight: bold; font-size: 15px; cursor: pointer; box-shadow: var(--shadow); }
        #aiChatToggle:hover { background: #0a8a57; }
        #aiChatPanel { position: fixed; right: 22px; bottom: 86px; z-index: 41; width: 360px; max-width: calc(100vw - 30px);
            height: 460px; max-height: calc(100vh - 120px); background: #fff; border-radius: 14px;
            box-shadow: var(--shadow); display: flex; flex-direction: column; overflow: hidden; }
        #aiChatPanel.hidden { display: none; }
        .ai-chat-head { background: var(--green-dark); color: #fff; padding: 14px 16px; font-weight: bold;
            border-bottom: 3px solid var(--gold); }
        .ai-chat-head small { display: block; font-weight: normal; font-size: 11.5px; color: #d8e6dd; margin-top: 2px; }
        #aiChatLog { flex: 1; overflow-y: auto; padding: 14px; background: #f4f7f4; display: flex; flex-direction: column; gap: 10px; }
        .ai-msg { max-width: 85%; padding: 10px 13px; border-radius: 12px; font-size: 14px; line-height: 1.45; white-space: pre-wrap; }
        .ai-msg.user { align-self: flex-end; background: var(--green); color: #fff; }
        .ai-msg.bot { align-self: flex-start; background: #fff; border: 1px solid #dfe7e1; }
        .ai-msg.err { align-self: flex-start; background: var(--danger-bg); color: var(--danger); }
        #aiChatForm { display: flex; gap: 8px; padding: 10px; border-top: 1px solid #e3e9e4; }
        #aiChatForm input { flex: 1; height: 42px; padding: 0 12px; border: 1px solid #bbb; border-radius: 8px; font: 14px inherit; }
        #aiChatForm button { height: 42px; padding: 0 16px; border: 0; border-radius: 8px; background: var(--green); color: #fff; font-weight: bold; cursor: pointer; }
        #aiChatForm button:disabled { opacity: .6; cursor: not-allowed; }
 
        .ai-header-actions { display: flex; align-items: center; gap: 12px; position: relative; }
        #aiBellBtn { position: relative; height: 40px; width: 44px; border: 1px solid rgba(255,255,255,.4); border-radius: 6px;
            background: transparent; color: #fff; font-size: 18px; cursor: pointer; }
        #aiBellBtn:hover { background: rgba(255,255,255,.12); }
        #aiBellCount { position: absolute; top: -6px; right: -6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
            background: var(--danger); color: #fff; font-size: 11px; font-weight: bold; display: none; align-items: center; justify-content: center; }
        #aiBellPanel { position: absolute; top: 50px; right: 0; width: 340px; max-width: 90vw; max-height: 380px; overflow-y: auto;
            background: #fff; color: var(--text); border-radius: 10px; box-shadow: var(--shadow); z-index: 45; }
        #aiBellPanel.hidden { display: none; }
        #aiBellPanel li { list-style: none; padding: 12px 14px; border-bottom: 1px solid #eee; font-size: 13.5px; }
        #aiBellPanel li.unread { background: #f1f8f3; }
        #aiBellPanel small { display: block; color: var(--muted); margin-top: 3px; }
        #aiBellPanel .ai-empty { padding: 18px; color: var(--muted); font-size: 13.5px; }
 
        .ai-verdict { margin-top: 10px; padding: 12px 14px; border-radius: 8px; font-size: 13.5px; line-height: 1.45; text-align: left; }
        .ai-verdict.ok { background: var(--success-bg); color: var(--success); }
        .ai-verdict.warn { background: #fff6dd; color: #7a5b00; }
        .ai-verdict.bad { background: var(--danger-bg); color: var(--danger); }
        .ai-verdict.info { background: #eceeec; color: #52605a; }
        .ai-verdict ul { margin: 6px 0 0 18px; }
        .ai-verdict .ai-foot { display: block; margin-top: 8px; font-size: 11.5px; opacity: .8; }
 
        .flag-badge { display: inline-block; margin-left: 8px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: bold; cursor: help; }
        .flag-badge.urgent { background: var(--danger-bg); color: var(--danger); }
        .flag-badge.delayed { background: #fff0d9; color: #a35a00; }
        #adminReqBtn { margin-top: 18px; height: 44px; padding: 0 18px; border: 1px solid var(--green); border-radius: 8px;
            background: #fff; color: var(--green); font-weight: bold; cursor: pointer; }
        #adminReqBtn:hover { background: var(--green); color: #fff; }
    `;
    document.head.appendChild(style);
 
    /* ---------- verdict renderer (used by student + signatory) ---------- */
    function renderVerdict(box, d, audience) {
        const map = {
            looks_complete: ["ok", "✅ Looks complete"],
            possible_issues: ["warn", "⚠️ Possible issues found"],
            unreadable: ["bad", "❌ Hard to read"],
            no_requirements: ["info", "ℹ️ Not checked"]
        };
        const [cls, title] = map[d.verdict] || map.possible_issues;
        const issues = (d.issues || []).map(i => `<li>${escapeHtml(i)}</li>`).join("");
        const foot = audience === "staff"
            ? "AI suggestion only. You make the final decision."
            : "AI suggestion only. The office makes the final decision, and you can still submit.";
        box.innerHTML = `<div class="ai-verdict ${cls}"><strong>${title}</strong><br>${escapeHtml(d.summary || "")}` +
            (issues ? `<ul>${issues}</ul>` : "") + `<span class="ai-foot">${foot}</span></div>`;
    }
 
    /* =====================================================
       1. CHAT ASSISTANT
       ===================================================== */
    const chatBtn = document.createElement("button");
    chatBtn.id = "aiChatToggle";
    chatBtn.type = "button";
    chatBtn.textContent = "💬 Ask ClearSync AI";
 
    const chatPanel = document.createElement("div");
    chatPanel.id = "aiChatPanel";
    chatPanel.className = "hidden";
    chatPanel.innerHTML = `
        <div class="ai-chat-head">ClearSync AI Assistant
            <small>Answers come from your office requirements and clearance status.</small></div>
        <div id="aiChatLog"></div>
        <form id="aiChatForm">
            <input type="text" id="aiChatInput" maxlength="500" placeholder="Ask about a requirement…" autocomplete="off">
            <button type="submit">Send</button>
        </form>`;
    document.body.append(chatBtn, chatPanel);
 
    const chatLog = $("aiChatLog");
    const chatInput = $("aiChatInput");
    let chatHistory = [];
    let chatOwner = "";
 
    function addMsg(text, cls) {
        const div = document.createElement("div");
        div.className = `ai-msg ${cls}`;
        div.textContent = text;
        chatLog.appendChild(div);
        chatLog.scrollTop = chatLog.scrollHeight;
        return div;
    }
    function resetChat() {
        chatHistory = [];
        chatLog.innerHTML = "";
        addMsg("Hi! Ask me which documents each office needs, what is still pending for you, or why an office is locked.", "bot");
    }
 
    chatBtn.onclick = () => {
        chatPanel.classList.toggle("hidden");
        if (!chatPanel.classList.contains("hidden")) chatInput.focus();
    };
 
    $("aiChatForm").addEventListener("submit", async e => {
        e.preventDefault();
        const text = chatInput.value.trim();
        if (!text) return;
        chatInput.value = "";
        addMsg(text, "user");
        const sendBtn = e.target.querySelector("button");
        sendBtn.disabled = true;
        const thinking = addMsg("Thinking…", "bot");
        try {
            const { reply } = await aiPost("/ai/chat", { studentId: currentStudentId, message: text, history: chatHistory });
            thinking.textContent = reply;
            chatHistory.push({ role: "user", content: text }, { role: "assistant", content: reply });
        } catch (err) {
            thinking.className = "ai-msg err";
            thinking.textContent = err.message;
        }
        sendBtn.disabled = false;
        chatLog.scrollTop = chatLog.scrollHeight;
    });
 
    /* =====================================================
       2. NOTIFICATION BELL (student dashboard)
       ===================================================== */
    const studentHeader = $("studentDashboardPage").querySelector(".dash-header");
    const logoutBtn = $("studentLogout");
    const actions = document.createElement("div");
    actions.className = "ai-header-actions";
    studentHeader.insertBefore(actions, logoutBtn);
 
    const bell = document.createElement("button");
    bell.id = "aiBellBtn";
    bell.type = "button";
    bell.setAttribute("aria-label", "Notifications");
    bell.innerHTML = `🔔<span id="aiBellCount"></span>`;
    const bellPanel = document.createElement("ul");
    bellPanel.id = "aiBellPanel";
    bellPanel.className = "hidden";
    actions.append(bell, logoutBtn, bellPanel);
 
    function setBellCount(n) {
        const el = $("aiBellCount");
        el.textContent = n > 9 ? "9+" : String(n);
        el.style.display = n > 0 ? "flex" : "none";
    }
 
    async function loadNotifications(markRead) {
        if (!currentStudentId) return;
        try {
            const data = await aiApi(`/students/${encodeURIComponent(currentStudentId)}/notifications`);
            setBellCount(data.unread);
            bellPanel.innerHTML = data.items.length
                ? data.items.map(n => `<li class="${n.is_read ? "" : "unread"}">${escapeHtml(n.message)}<small>${escapeHtml(new Date(n.created_at).toLocaleString())}</small></li>`).join("")
                : `<li class="ai-empty">No notifications yet.</li>`;
            if (markRead && data.unread) {
                await aiApi(`/students/${encodeURIComponent(currentStudentId)}/notifications/read`, { method: "PATCH" });
                setBellCount(0);
            }
        } catch { /* notifications are non-essential */ }
    }
 
    bell.onclick = async () => {
        const opening = bellPanel.classList.contains("hidden");
        bellPanel.classList.toggle("hidden");
        if (opening) await loadNotifications(true);
    };
 
    /* ---------- visibility / per-student reset ---------- */
    setInterval(() => {
        const onStudentPage = $("studentDashboardPage").classList.contains("active") ||
                              $("studentInfoPage").classList.contains("active");
        chatBtn.style.display = onStudentPage ? "block" : "none";
        if (!onStudentPage) {
            chatPanel.classList.add("hidden");
            bellPanel.classList.add("hidden");
        }
        if (currentStudentId !== chatOwner) {
            chatOwner = currentStudentId;
            resetChat();
            setBellCount(0);
            if (chatOwner) loadNotifications(false);
        }
    }, 400);
    setInterval(() => {
        if ($("studentDashboardPage").classList.contains("active")) loadNotifications(false);
    }, 30000);
 
    /* =====================================================
       3. AI DOCUMENT PRE-CHECK (student, before submitting)
       ===================================================== */
    const fileInput = $("submissionFile");
    const preCheckBox = document.createElement("div");
    fileInput.parentElement.appendChild(preCheckBox);
    let preCheckToken = 0;
 
    fileInput.addEventListener("change", async () => {
        const token = ++preCheckToken;
        preCheckBox.innerHTML = "";
        const file = fileInput.files[0];
        if (!file) return;
        preCheckBox.innerHTML = `<div class="ai-verdict info">🤖 AI is checking your file…</div>`;
        const fd = new FormData();
        fd.append("file", file);
        fd.append("office", activeSubmissionOffice);
        fd.append("studentId", currentStudentId);
        try {
            const res = await fetch("/api/ai/check-document", { method: "POST", body: fd });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Check failed.");
            if (token === preCheckToken) renderVerdict(preCheckBox, data, "student");
        } catch (err) {
            if (token === preCheckToken) {
                preCheckBox.innerHTML = `<div class="ai-verdict info">AI check unavailable: ${escapeHtml(err.message)} You can still submit.</div>`;
            }
        }
    });
 
    const originalOpenSubmission = window.openSubmissionModal;
    window.openSubmissionModal = async function (office) {
        preCheckToken++;
        preCheckBox.innerHTML = "";
        return originalOpenSubmission(office);
    };
 
    /* =====================================================
       4. AI SUGGESTION IN THE REVIEW MODAL (signatory)
       ===================================================== */
    const reviewAiBox = document.createElement("div");
    $("reviewMeta").insertAdjacentElement("afterend", reviewAiBox);
 
    const originalOpenReview = window.openReviewModal;
    window.openReviewModal = async function (studentId, office) {
        reviewAiBox.innerHTML = "";
        await originalOpenReview(studentId, office);
        if (!activeReviewLatest) return;
        const submissionId = activeReviewLatest.id;
        reviewAiBox.innerHTML = `<div class="ai-verdict info">🤖 AI is reviewing the submission…</div>`;
        try {
            const data = await aiPost(`/ai/submissions/${submissionId}/check`, {});
            if (activeReviewLatest && activeReviewLatest.id === submissionId) renderVerdict(reviewAiBox, data, "staff");
        } catch (err) {
            reviewAiBox.innerHTML = `<div class="ai-verdict info">AI check unavailable: ${escapeHtml(err.message)}</div>`;
        }
    };
 
    /* =====================================================
       5. URGENT / DELAYED BADGES (office + role dashboards)
       ===================================================== */
    async function decorateFlags() {
        if (currentLoginType !== "office") return;
        let flags;
        try {
            flags = await aiApi(`/ai/flags?office=${encodeURIComponent(currentSelection)}`);
        } catch { return; }
 
        const byStudent = {};
        flags.forEach(f => { byStudent[f.studentId] = f; });
 
        document.querySelectorAll("#departmentStudentTable .review-btn").forEach(btn => {
            const flag = byStudent[btn.getAttribute("data-id")];
            if (!flag) return;
            const badge = document.createElement("span");
            badge.className = `flag-badge ${flag.delayed ? "delayed" : "urgent"}`;
            badge.textContent = flag.delayed ? "⏰ Delayed" : "🔴 Urgent";
            badge.title = flag.reasons.join("\n");
            btn.insertAdjacentElement("afterend", badge);
        });
 
        const urgent = flags.filter(f => !f.delayed).length;
        const delayed = flags.filter(f => f.delayed).length;
        $("departmentStats").insertAdjacentHTML("beforeend",
            `<div class="stat-card"><div class="stat-icon">🚩</div><div>
                <div class="stat-value">${flags.length}</div>
                <div class="stat-label">Flagged (${urgent} urgent, ${delayed} delayed)</div></div></div>`);
    }
 
    const originalRenderDepartment = window.renderDepartmentDashboard;
    window.renderDepartmentDashboard = async function () {
        await originalRenderDepartment();
        await decorateFlags();
    };
 
    /* =====================================================
       6. ADMIN: MANAGE OFFICE REQUIREMENTS
       ===================================================== */
    const reqBtn = document.createElement("button");
    reqBtn.id = "adminReqBtn";
    reqBtn.type = "button";
    reqBtn.textContent = "📋 Manage Office Requirements";
    $("adminDashboardPage").querySelector(".dash-sidebar").appendChild(reqBtn);
 
    const reqModal = document.createElement("div");
    reqModal.className = "modal-overlay hidden";
    reqModal.innerHTML = `
        <div class="modal-box">
            <button type="button" class="modal-close" id="adminReqClose">×</button>
            <h2>Office Requirements</h2>
            <p class="dash-subtext">What each office needs from students. The AI assistant and the AI document check use only this text.</p>
            <div class="field-group"><select id="adminReqOffice" style="width:100%;height:46px;padding:0 12px;border:1px solid #bbb;border-radius:7px;"></select></div>
            <div class="field-group"><textarea id="adminReqText" rows="6" maxlength="4000"
                style="width:100%;padding:10px;border-radius:7px;border:1px solid #bbb;font:14px inherit;"></textarea></div>
            <button type="button" class="login-btn" id="adminReqSave">Save Requirements</button>
        </div>`;
    document.body.appendChild(reqModal);
 
    const reqSelect = $("adminReqOffice");
    const reqText = $("adminReqText");
    let reqMap = {};
 
    reqSelect.innerHTML = [...OFFICE_LOGIN_OFFICES, ...ADMIN_ROLE_OFFICES]
        .map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join("");
    reqSelect.onchange = () => { reqText.value = reqMap[reqSelect.value] || ""; };
 
    reqBtn.onclick = async () => {
        try {
            reqMap = await aiApi("/ai/requirements");
        } catch (err) {
            return alert(err.message);
        }
        reqText.value = reqMap[reqSelect.value] || "";
        reqModal.classList.remove("hidden");
    };
    $("adminReqClose").onclick = () => reqModal.classList.add("hidden");
    reqModal.addEventListener("click", e => { if (e.target === reqModal) reqModal.classList.add("hidden"); });
 
    $("adminReqSave").onclick = async () => {
        try {
            await aiApi("/ai/requirements", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ office: reqSelect.value, requirements: reqText.value })
            });
            reqMap[reqSelect.value] = reqText.value;
            alert("Requirements saved.");
        } catch (err) {
            alert(err.message);
        }
    };
})();
 