const pages = document.querySelectorAll(".page");
const PSGC_BASE = "https://psgc.gitlab.io/api";
const HTC_EMAIL_SUFFIX = "@online.htcgsc.edu.ph";
const PAGE_SIZE = 8;
const API_BASE = "/api";

// The 5 academic departments/programs. Edit this list to add or
// remove a department everywhere it is used (registration, the
// Department/Office login dropdown, and the admin filter).
const DEPARTMENTS = ["CETE", "CTE", "CBMA", "CCJE", "CAS"];

// The 7 offices that log in through the "Department / Office" portal
// (alongside the 5 departments above). Each of these can only see and
// approve/reject the ONE office column that belongs to them.
const OFFICE_LOGIN_OFFICES = [
    "Student Affairs & Development Office (SADO)",
    "Sports Development Director/Coordinator",
    "College Health Services Office (CHSO)",
    "Social Orientation & Community Involvement (SOCI)",
    "Guidance Counselor",
    "Librarian",
    "Registrar"
];

// The 3 higher-level offices that log in through the Administrator
// portal (selected from the role dropdown on that login form). Each
// of these is LOCKED per-student until that student clears the 6
// gate offices (everything above except Registrar); Program Dean/Head
// unlocks first, and once approved, VP for Academics and VP for
// Finance open up. See computeUnlocked-equivalent logic on the server.
const ADMIN_ROLE_OFFICES = ["Program Dean/Head", "VP for Academics", "VP for Finance"];

const showPage = id => {
    pages.forEach(p => p.classList.remove("active"));
    document.getElementById(id).classList.add("active");
};

const escapeHtml = str => String(str ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

const fullName = s => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");
const addressText = s => [s.barangay, s.city, (s.province && s.province !== "N/A") ? s.province : null, s.region, s.zip]
    .filter(Boolean).join(", ");
const clearanceOf = s => s.clearance || {};
const unlockedOf = s => s.unlocked || {};

const showWarning = (el, msg) => { if (el) { el.textContent = msg; el.classList.add("show"); } };
const hideWarning = el => { if (el) { el.textContent = ""; el.classList.remove("show"); } };
const clearAllWarnings = () => document.querySelectorAll(".field-warning").forEach(hideWarning);

const navTargets = {
    departmentButton: "departmentPage",
    studentButton: "studentPage",
    adminButton: "adminPage",
    registerButton: "registerPage",
    departmentBack: "homePage",
    studentBack: "homePage",
    adminBack: "homePage",
    registerBack: "studentPage",
    adminLogout: "homePage",
    departmentLogout: "homePage",
    studentLogout: "homePage",
    studentInfoLogout: "homePage"
};

Object.entries(navTargets).forEach(([btnId, pageId]) => {
    document.getElementById(btnId).onclick = () => showPage(pageId);
});

/* =========================================================
   API HELPERS — every call to the MySQL-backed server goes
   through one of these. Each throws an Error with a friendly
   message on failure so callers can just show it in an alert.
   ========================================================= */

async function apiPost(path, body) {
    const res = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
    return data;
}

async function apiPatch(path, body) {
    const res = await fetch(`${API_BASE}${path}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
    return data;
}

async function apiDelete(path) {
    const res = await fetch(`${API_BASE}${path}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
    return data;
}

async function apiGet(path) {
    const res = await fetch(`${API_BASE}${path}`);
    if (res.status === 404) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not reach the server.");
    return data;
}

async function apiUpload(path, formData) {
    const res = await fetch(`${API_BASE}${path}`, { method: "POST", body: formData });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Upload failed. Please try again.");
    return data;
}

const apiRegister = payload => apiPost("/register", payload);
const apiLoginStudent = (id, password) => apiPost("/login/student", { id, password });
const apiLoginAdmin = (email, password) => apiPost("/login/admin", { email, password });
const apiLoginDepartment = (department, id, password) => apiPost("/login/department", { department, id, password });
const apiGetStudents = department => apiGet(department ? `/students?department=${encodeURIComponent(department)}` : "/students");
const apiGetStudent = id => apiGet(`/students/${encodeURIComponent(id)}`);
const apiToggleClearance = (id, office) => apiPatch(`/students/${encodeURIComponent(id)}/clearance`, { office });
const apiToggleVerified = id => apiPatch(`/students/${encodeURIComponent(id)}/verify`, {});
const apiDeleteStudent = id => apiDelete(`/students/${encodeURIComponent(id)}`);

const apiGetSubmissions = (studentId, office) => apiGet(
    `/students/${encodeURIComponent(studentId)}/submissions${office ? `?office=${encodeURIComponent(office)}` : ""}`
);
function apiUploadSubmission(studentId, office, file) {
    const formData = new FormData();
    formData.append("office", office);
    formData.append("file", file);
    return apiUpload(`/students/${encodeURIComponent(studentId)}/submissions`, formData);
}
const apiReviewSubmission = (submissionId, action, comment) =>
    apiPatch(`/submissions/${encodeURIComponent(submissionId)}/review`, { action, comment });

/* =========================================================
   REGISTRATION — field references
   ========================================================= */

const regFirstName = document.getElementById("regFirstName");
const regFirstNameWarning = document.getElementById("regFirstNameWarning");
const regMiddleName = document.getElementById("regMiddleName");
const regMiddleNameWarning = document.getElementById("regMiddleNameWarning");
const regLastName = document.getElementById("regLastName");
const regLastNameWarning = document.getElementById("regLastNameWarning");

const regId = document.getElementById("regId");
const regIdWarning = document.getElementById("regIdWarning");

const regDepartment = document.getElementById("regDepartment");
const regYearLevel = document.getElementById("regYearLevel");

let regRegion = document.getElementById("regRegion");
const regRegionWarning = document.getElementById("regRegionWarning");
let regProvince = document.getElementById("regProvince");
const regProvinceWarning = document.getElementById("regProvinceWarning");
let regCity = document.getElementById("regCity");
const regCityWarning = document.getElementById("regCityWarning");
let regBarangay = document.getElementById("regBarangay");
const regBarangayWarning = document.getElementById("regBarangayWarning");

const regZip = document.getElementById("regZip");
const regZipWarning = document.getElementById("regZipWarning");

const regContact = document.getElementById("regContact");
const regContactWarning = document.getElementById("regContactWarning");

const regEmail = document.getElementById("regEmail");
const regEmailWarning = document.getElementById("regEmailWarning");
const emailCheckBtn = document.getElementById("emailCheckBtn");
const emailVerifyBox = document.getElementById("emailVerifyBox");
const emailVerifyMessage = document.getElementById("emailVerifyMessage");
const emailImMeBtn = document.getElementById("emailImMeBtn");
let emailVerified = false;

const passwordInput = document.getElementById("password");
const passwordWarning = document.getElementById("passwordWarning");
const confirmPasswordInput = document.getElementById("confirmPassword");
const confirmPasswordWarning = document.getElementById("confirmPasswordWarning");

/* =========================================================
   NAME FIELDS — letters and spaces only
   ========================================================= */

const NAME_DISALLOWED = /[^A-Za-zÀ-ÖØ-öø-ÿ\s]/g;

function wireNameField(input, warningEl) {
    input.addEventListener("input", () => {
        const raw = input.value;
        const cleaned = raw.replace(NAME_DISALLOWED, "");
        if (cleaned !== raw) {
            input.value = cleaned;
            showWarning(warningEl, "Numbers and special characters (like - or _) are not allowed in a name.");
        } else {
            hideWarning(warningEl);
        }
    });
}
wireNameField(regFirstName, regFirstNameWarning);
wireNameField(regMiddleName, regMiddleNameWarning);
wireNameField(regLastName, regLastNameWarning);

/* =========================================================
   STUDENT ID — numbers only
   ========================================================= */

regId.addEventListener("input", () => {
    const raw = regId.value;
    const cleaned = raw.replace(/[^0-9]/g, "");
    if (cleaned !== raw) {
        regId.value = cleaned;
        showWarning(regIdWarning, "Student ID must contain numbers only.");
    } else {
        hideWarning(regIdWarning);
    }
});

/* =========================================================
   ZIP CODE — numbers only, 4 digits
   ========================================================= */

regZip.addEventListener("input", () => {
    const raw = regZip.value;
    const hadLetters = /[^0-9]/.test(raw);
    const digits = raw.replace(/[^0-9]/g, "").slice(0, 4);
    regZip.value = digits;
    if (hadLetters) {
        showWarning(regZipWarning, "Zip code must contain numbers only.");
    } else if (digits.length > 0 && digits.length < 4) {
        showWarning(regZipWarning, "Zip code must be 4 digits.");
    } else {
        hideWarning(regZipWarning);
    }
});

/* =========================================================
   CONTACT NUMBER — numbers only, exactly 11 digits
   ========================================================= */

regContact.addEventListener("input", () => {
    const raw = regContact.value;
    const hadLetters = /[^0-9]/.test(raw);
    const digits = raw.replace(/[^0-9]/g, "").slice(0, 11);
    regContact.value = digits;
    if (hadLetters) {
        showWarning(regContactWarning, "Contact number must contain numbers only.");
    } else if (digits.length > 0 && digits.length < 11) {
        showWarning(regContactWarning, "Contact number must be exactly 11 digits.");
    } else {
        hideWarning(regContactWarning);
    }
});

/* =========================================================
   ADDRESS — Region > Province > City/Municipality > Barangay
   Data source: PSGC public API (live Philippine geographic data)
   ========================================================= */

function fillSelect(select, items, placeholder) {
    select.innerHTML = `<option value="">${placeholder}</option>` +
        items.map(it => `<option value="${it.code}">${escapeHtml(it.name)}</option>`).join("");
}

function lockSelect(select, placeholder) {
    if (select.tagName === "SELECT") {
        select.innerHTML = `<option value="">${placeholder}</option>`;
        select.disabled = true;
    }
}

async function loadRegions() {
    try {
        const res = await fetch(`${PSGC_BASE}/regions/`);
        if (!res.ok) throw new Error("bad response");
        const data = await res.json();
        data.sort((a, b) => a.name.localeCompare(b.name));
        fillSelect(regRegion, data, "Select Region");
    } catch (err) {
        regRegion.innerHTML = '<option value="">Could not load — check your internet connection</option>';
        showWarning(regRegionWarning, "The region list failed to load. Please check your internet connection and reload the page.");
    }
}

regRegion.addEventListener("change", async () => {
    lockSelect(regProvince, "Select Region First");
    lockSelect(regCity, "Select Province First");
    lockSelect(regBarangay, "Select City/Municipality First");
    hideWarning(regProvinceWarning);
    hideWarning(regCityWarning);
    hideWarning(regBarangayWarning);

    const code = regRegion.value;
    if (!code) return;

    regProvince.innerHTML = '<option value="">Loading provinces…</option>';
    try {
        const res = await fetch(`${PSGC_BASE}/regions/${code}/provinces/`);
        if (!res.ok) throw new Error("bad response");
        const provinces = await res.json();

        if (provinces.length) {
            provinces.sort((a, b) => a.name.localeCompare(b.name));
            fillSelect(regProvince, provinces, "Select Province");
            regProvince.disabled = false;
        } else {
            // Regions like NCR have no provinces — cities/municipalities sit directly under the region.
            regProvince.innerHTML = '<option value="N/A" selected>N/A — this region has no provinces</option>';
            if (regCity.tagName === "SELECT") {
                regCity.innerHTML = '<option value="">Loading cities/municipalities…</option>';
                const cityRes = await fetch(`${PSGC_BASE}/regions/${code}/cities-municipalities/`);
                const cities = await cityRes.json();
                cities.sort((a, b) => a.name.localeCompare(b.name));
                fillSelect(regCity, cities, "Select City/Municipality");
                regCity.disabled = false;
            }
        }
    } catch (err) {
        regProvince.innerHTML = '<option value="">Could not load — check your connection</option>';
        showWarning(regProvinceWarning, "The province list failed to load. Please check your internet connection.");
    }
});

regProvince.addEventListener("change", async () => {
    lockSelect(regCity, "Select Province First");
    lockSelect(regBarangay, "Select City/Municipality First");
    hideWarning(regCityWarning);
    hideWarning(regBarangayWarning);

    const code = regProvince.value;
    if (!code || code === "N/A" || regCity.tagName !== "SELECT") return;

    regCity.innerHTML = '<option value="">Loading cities/municipalities…</option>';
    try {
        const res = await fetch(`${PSGC_BASE}/provinces/${code}/cities-municipalities/`);
        if (!res.ok) throw new Error("bad response");
        const cities = await res.json();
        cities.sort((a, b) => a.name.localeCompare(b.name));
        fillSelect(regCity, cities, "Select City/Municipality");
        regCity.disabled = false;
    } catch (err) {
        regCity.innerHTML = '<option value="">Could not load — check your connection</option>';
        showWarning(regCityWarning, "The city/municipality list failed to load. Please check your internet connection, or type it in manually below.");
    }
});

regCity.addEventListener("change", async () => {
    if (regBarangay.tagName !== "SELECT") return;
    lockSelect(regBarangay, "Select City/Municipality First");
    hideWarning(regBarangayWarning);

    const code = regCity.value;
    if (!code) return;

    regBarangay.innerHTML = '<option value="">Loading barangays…</option>';
    try {
        const res = await fetch(`${PSGC_BASE}/cities-municipalities/${code}/barangays/`);
        if (!res.ok) throw new Error("bad response");
        const barangays = await res.json();
        barangays.sort((a, b) => a.name.localeCompare(b.name));
        fillSelect(regBarangay, barangays, "Select Barangay");
        regBarangay.disabled = false;
    } catch (err) {
        regBarangay.innerHTML = '<option value="">Could not load — check your connection</option>';
        showWarning(regBarangayWarning, "The barangay list failed to load. Please check your internet connection, or type it in manually below.");
    }
});

document.getElementById("cityManualToggle").addEventListener("click", function () {
    const manual = document.createElement("input");
    manual.type = "text";
    manual.id = "regCity";
    manual.placeholder = "Type your City / Municipality";
    regCity.replaceWith(manual);
    regCity = manual;
    this.remove();
    // Once the city is typed manually, the barangay list can no longer be looked up either.
    const barangayToggle = document.getElementById("barangayManualToggle");
    if (barangayToggle) barangayToggle.click();
});

document.getElementById("barangayManualToggle").addEventListener("click", function () {
    const manual = document.createElement("input");
    manual.type = "text";
    manual.id = "regBarangay";
    manual.placeholder = "Type your Barangay";
    regBarangay.replaceWith(manual);
    regBarangay = manual;
    this.remove();
});

function resetAddressCascade() {
    if (regRegion.tagName === "SELECT") regRegion.value = "";
    if (regProvince.tagName === "SELECT") lockSelect(regProvince, "Select Region First");
    if (regCity.tagName === "SELECT") lockSelect(regCity, "Select Province First"); else regCity.value = "";
    if (regBarangay.tagName === "SELECT") lockSelect(regBarangay, "Select City/Municipality First"); else regBarangay.value = "";
}

loadRegions();

/* =========================================================
   EMAIL — must end with @online.htcgsc.edu.ph, plus a demo
   "verify it's you" step before the form can be submitted
   ========================================================= */

function isValidHtcEmail(email) {
    const basicShape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    return basicShape && email.toLowerCase().endsWith(HTC_EMAIL_SUFFIX);
}

regEmail.addEventListener("input", () => {
    emailVerified = false;
    emailVerifyBox.classList.add("hidden");
    if (regEmail.value && !isValidHtcEmail(regEmail.value)) {
        showWarning(regEmailWarning, `That email looks invalid. It must end with ${HTC_EMAIL_SUFFIX}`);
    } else {
        hideWarning(regEmailWarning);
    }
});

emailCheckBtn.addEventListener("click", () => {
    if (!isValidHtcEmail(regEmail.value)) {
        showWarning(regEmailWarning, `That email looks invalid. It must end with ${HTC_EMAIL_SUFFIX}`);
        return;
    }
    hideWarning(regEmailWarning);
    emailVerifyBox.classList.remove("hidden");
    emailImMeBtn.classList.remove("hidden");
    emailVerifyMessage.textContent = `A verification notice was sent for ${regEmail.value}. (Demo only — no real email is sent.) Click below to confirm it's you.`;
});

emailImMeBtn.addEventListener("click", () => {
    emailVerified = true;
    emailVerifyMessage.textContent = "✅ Email verified. You may continue registering.";
    emailImMeBtn.classList.add("hidden");
});

/* =========================================================
   PASSWORD — at least 6 characters, needs 1 uppercase,
   1 lowercase, 1 number; special characters are allowed but
   not required
   ========================================================= */

const PASSWORD_MIN_LENGTH = 6;

function passwordIssues(pw) {
    const missing = [];
    if (pw.length < PASSWORD_MIN_LENGTH) missing.push(`${PASSWORD_MIN_LENGTH} characters`);
    if (!/[A-Z]/.test(pw)) missing.push("1 uppercase letter");
    if (!/[a-z]/.test(pw)) missing.push("1 lowercase letter");
    if (!/[0-9]/.test(pw)) missing.push("1 number");
    return missing;
}

passwordInput.addEventListener("input", () => {
    if (!passwordInput.value) { hideWarning(passwordWarning); return; }
    const missing = passwordIssues(passwordInput.value);
    if (missing.length) {
        showWarning(passwordWarning, "Password must contain at least " + missing.join(" and ") + ".");
    } else {
        hideWarning(passwordWarning);
    }
    if (confirmPasswordInput.value) confirmPasswordInput.dispatchEvent(new Event("input"));
});

confirmPasswordInput.addEventListener("input", () => {
    if (confirmPasswordInput.value && confirmPasswordInput.value !== passwordInput.value) {
        showWarning(confirmPasswordWarning, "Passwords do not match.");
    } else {
        hideWarning(confirmPasswordWarning);
    }
});

/* =========================================================
   REGISTER SUBMIT — posts to /api/register. New accounts are
   created with verification status "Pending" until the
   department they registered under reviews and verifies them.
   ========================================================= */

document.getElementById("registerForm").addEventListener("submit", async e => {
    e.preventDefault();

    const firstName = regFirstName.value.trim();
    const middleName = regMiddleName.value.trim();
    const lastName = regLastName.value.trim();
    const id = regId.value.trim();
    const department = regDepartment.value;
    const yearLevel = regYearLevel.value;

    const regionText = regRegion.value ? regRegion.options[regRegion.selectedIndex].text : "";
    const provinceText = regProvince.value === "N/A" ? "N/A" : (regProvince.value ? regProvince.options[regProvince.selectedIndex].text : "");
    const cityText = regCity.tagName === "INPUT" ? regCity.value.trim() : (regCity.value ? regCity.options[regCity.selectedIndex].text : "");
    const barangayText = regBarangay.tagName === "INPUT" ? regBarangay.value.trim() : (regBarangay.value ? regBarangay.options[regBarangay.selectedIndex].text : "");

    const zip = regZip.value.trim();
    const contact = regContact.value.trim();
    const email = regEmail.value.trim();
    const password = passwordInput.value;
    const confirmPw = confirmPasswordInput.value;

    const NAME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ\s]+$/;
    let error = null;

    if (!firstName || !NAME_RE.test(firstName)) error = error || "Please enter a valid first name.";
    if (!error && (!lastName || !NAME_RE.test(lastName))) error = error || "Please enter a valid last name.";
    if (!error && middleName && !NAME_RE.test(middleName)) error = error || "Please enter a valid middle name.";
    if (!error && !/^[0-9]+$/.test(id)) error = error || "Student ID must contain numbers only.";
    if (!error && !department) error = error || "Please select a department / program.";
    if (!error && !yearLevel) error = error || "Please select a year level.";
    if (!error && !regionText) error = error || "Please select a region.";
    if (!error && !provinceText) error = error || "Please select a province.";
    if (!error && !cityText) error = error || "Please select or type a city/municipality.";
    if (!error && !barangayText) error = error || "Please select or type a barangay.";
    if (!error && !/^[0-9]{4}$/.test(zip)) error = error || "Zip code must be exactly 4 digits.";
    if (!error && !/^[0-9]{11}$/.test(contact)) error = error || "Contact number must be exactly 11 digits.";
    if (!error && !isValidHtcEmail(email)) error = error || `Email must end with ${HTC_EMAIL_SUFFIX}`;
    if (!error && !emailVerified) error = error || "Please click Check, then \"It's me, continue\" to verify your email.";
    if (!error && passwordIssues(password).length) error = error || `Password must contain at least ${PASSWORD_MIN_LENGTH} characters, including 1 uppercase letter, 1 lowercase letter and 1 number.`;
    if (!error && password !== confirmPw) error = error || "Passwords do not match.";

    if (error) return alert(error);

    try {
        await apiRegister({
            firstName, middleName, lastName, id, department, yearLevel,
            region: regionText, province: provinceText, city: cityText, barangay: barangayText, zip,
            contact, email, password
        });
    } catch (err) {
        return alert(err.message);
    }

    alert(`Student registration submitted. Your ${department} department must verify your account before it is fully active. You can now log in.`);
    e.target.reset();
    resetAddressCascade();
    clearAllWarnings();
    emailVerified = false;
    emailVerifyBox.classList.add("hidden");
    emailImMeBtn.classList.remove("hidden");
    showPage("studentPage");
});

/* =========================================================
   STUDENT LOGIN + DASHBOARD
   ========================================================= */

let currentStudentId = "";

document.getElementById("studentForm").onsubmit = async e => {
    e.preventDefault();
    const id = document.getElementById("studentLoginId").value.trim();
    const password = document.getElementById("studentLoginPassword").value;

    let student;
    try {
        student = await apiLoginStudent(id, password);
    } catch (err) {
        return alert(err.message);
    }

    currentStudentId = student.id;
    renderStudentDashboard(student);
    e.target.reset();
    showPage("studentDashboardPage");
};

// Renders each office as a row with a status pill (Locked / Pending /
// Approved) plus a Submit/View action button that opens the document
// submission modal for that office. Pass interactive=false for a
// read-only rendering (used inside the shared detail modal).
function renderClearanceList(ul, clearance, unlocked, interactive = true) {
    const offices = Object.keys(clearance);
    ul.innerHTML = offices.map(office => {
        const status = clearance[office];
        const isUnlocked = unlocked ? unlocked[office] !== false : true;

        let pillCls = "";
        let pillText = status;
        if (!isUnlocked) { pillCls = "locked"; pillText = "Locked"; }
        else if (status === "Approved") { pillCls = "approved"; }

        let actionHtml = "";
        if (interactive) {
            if (!isUnlocked) {
                actionHtml = `<button type="button" class="small-btn" disabled>🔒 Locked</button>`;
            } else if (status === "Approved") {
                actionHtml = `<button type="button" class="small-btn view-submission-btn" data-office="${escapeHtml(office)}">View</button>`;
            } else {
                actionHtml = `<button type="button" class="small-btn view-submission-btn" data-office="${escapeHtml(office)}">Submit</button>`;
            }
        }

        return `<li>
            <div class="office-row-main">
                <span>${escapeHtml(office)}</span>
                <div class="office-actions">
                    <span class="status-pill ${pillCls}">${escapeHtml(pillText)}</span>
                    ${actionHtml}
                </div>
            </div>
        </li>`;
    }).join("") || '<li><span>No clearance record found for this account.</span></li>';

    if (interactive) {
        ul.querySelectorAll(".view-submission-btn").forEach(btn => {
            btn.onclick = () => openSubmissionModal(btn.getAttribute("data-office"));
        });
    }
}

function updateProgress(clearance) {
    const values = Object.values(clearance);
    const done = values.filter(v => v === "Approved").length;
    const total = values.length;
    const pending = total - done;
    const pct = total ? Math.round((done / total) * 100) : 0;
    document.getElementById("clearanceProgressFill").style.width = pct + "%";
    document.getElementById("clearanceProgressLabel").textContent =
        total ? `${done} of ${total} offices cleared (${pct}%) — ${pending} pending` : "No clearance record found for this account.";
}

function renderStudentInfo(student) {
    const info = document.getElementById("studentInfoList");
    info.innerHTML = "";
    [
        ["Name", fullName(student)],
        ["Student ID", student.id],
        ["Department", student.department],
        ["Year Level", student.yearLevel],
        ["Address", addressText(student)],
        ["Contact Number", student.contact],
        ["Email", student.email],
        ["Registration Status", student.verified ? "Verified by department" : "Pending department verification"]
    ].forEach(([label, value]) => {
        info.insertAdjacentHTML("beforeend", `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`);
    });
}

function renderStudentDashboard(student) {
    renderStudentInfo(student);

    const note = document.getElementById("studentVerificationNote");
    note.textContent = student.verified
        ? `Your ${student.department} department has verified your account.`
        : `Your ${student.department} department has not yet verified your account.`;
    note.classList.toggle("verified", !!student.verified);

    const clearance = clearanceOf(student);
    renderClearanceList(document.getElementById("clearanceList"), clearance, unlockedOf(student));
    updateProgress(clearance);
}

document.getElementById("myInfoButton").onclick = async () => {
    // Re-read from the DB in case a staff member updated something since login.
    let student;
    try {
        student = await apiGetStudent(currentStudentId);
    } catch (err) {
        return alert(err.message);
    }
    if (student) renderStudentInfo(student);
    showPage("studentInfoPage");
};

document.getElementById("studentInfoBack").onclick = async () => {
    let student;
    try {
        student = await apiGetStudent(currentStudentId);
    } catch (err) {
        return alert(err.message);
    }
    if (student) renderStudentDashboard(student);
    showPage("studentDashboardPage");
};

/* =========================================================
   DOCUMENT SUBMISSIONS — shared helpers for rendering a file
   preview and a submission history list, used by both the
   student's "Submit Document" modal and the office/admin
   "Review Submission" modal.
   ========================================================= */

const submissionFileUrl = sub => `/uploads/${encodeURIComponent(sub.stored_name)}`;
const isImageSubmission = sub => /^image\//.test(sub.mime_type || "");

function renderSubmissionPreview(container, sub) {
    if (!sub) { container.innerHTML = ""; return; }
    if (isImageSubmission(sub)) {
        container.innerHTML = `<img src="${submissionFileUrl(sub)}" alt="${escapeHtml(sub.original_name)}">`;
    } else {
        container.innerHTML = `<a class="file-link" href="${submissionFileUrl(sub)}" target="_blank" rel="noopener">📄 ${escapeHtml(sub.original_name)}</a>`;
    }
}

function submissionHistoryHtml(subs) {
    if (!subs || !subs.length) return '<li><span>No submissions yet.</span></li>';
    return subs.map(s => {
        const cls = s.status === "Approved" ? "approved" : s.status === "Denied" ? "denied" : "";
        const date = new Date(s.submitted_at).toLocaleString();
        const commentHtml = (s.status === "Denied" && s.comment)
            ? `<div class="denial-note">Reason: ${escapeHtml(s.comment)}</div>` : "";
        return `<li>
            <div>
                <a href="${submissionFileUrl(s)}" target="_blank" rel="noopener">${escapeHtml(s.original_name)}</a><br>
                <small>${date}</small>
                ${commentHtml}
            </div>
            <span class="status-pill ${cls}">${escapeHtml(s.status)}</span>
        </li>`;
    }).join("");
}

/* ---- STUDENT: Submit / View Document modal ---- */

const submissionModal = document.getElementById("submissionModal");
const submissionModalTitle = document.getElementById("submissionModalTitle");
const submissionModalSubtext = document.getElementById("submissionModalSubtext");
const submissionLockedNote = document.getElementById("submissionLockedNote");
const submissionForm = document.getElementById("submissionForm");
const submissionFile = document.getElementById("submissionFile");
const submissionSubmitBtn = document.getElementById("submissionSubmitBtn");
const submissionHistoryList = document.getElementById("submissionHistoryList");

let activeSubmissionOffice = "";

async function openSubmissionModal(office) {
    activeSubmissionOffice = office;
    submissionModalTitle.textContent = `Submit Document — ${office}`;
    submissionModalSubtext.textContent = "";
    submissionLockedNote.classList.add("hidden");
    submissionLockedNote.classList.remove("verified");
    submissionForm.classList.remove("hidden");

    let student;
    try {
        student = await apiGetStudent(currentStudentId);
    } catch (err) {
        return alert(err.message);
    }
    if (!student) return;

    const unlocked = unlockedOf(student)[office] !== false;
    const status = clearanceOf(student)[office];

    if (!unlocked) {
        submissionLockedNote.textContent = "🔒 This office is still locked. Complete the other offices' requirements first before you can submit here.";
        submissionLockedNote.classList.remove("hidden");
        submissionForm.classList.add("hidden");
    } else if (status === "Approved") {
        submissionLockedNote.textContent = "✅ This office has already approved your clearance. No further submission is needed.";
        submissionLockedNote.classList.remove("hidden");
        submissionLockedNote.classList.add("verified");
        submissionForm.classList.add("hidden");
    } else {
        submissionModalSubtext.textContent = "Upload a clear photo or PDF of the requirement for this office.";
        submissionFile.value = "";
    }

    let subs = [];
    try {
        subs = await apiGetSubmissions(currentStudentId, office) || [];
    } catch (err) { /* history is non-essential; ignore failures here */ }

    submissionHistoryList.innerHTML = submissionHistoryHtml(subs);

    if (unlocked && status !== "Approved" && subs.length && subs[0].status === "Denied" && subs[0].comment) {
        submissionModalSubtext.innerHTML =
            `<span style="color:var(--danger);font-weight:bold;">Denied:</span> ${escapeHtml(subs[0].comment)} — please fix and resubmit below.`;
    }

    submissionModal.classList.remove("hidden");
}

document.getElementById("submissionModalClose").onclick = () => submissionModal.classList.add("hidden");
submissionModal.addEventListener("click", e => { if (e.target === submissionModal) submissionModal.classList.add("hidden"); });

submissionForm.addEventListener("submit", async e => {
    e.preventDefault();
    const file = submissionFile.files[0];
    if (!file) return alert("Please choose a file first.");

    submissionSubmitBtn.disabled = true;
    submissionSubmitBtn.textContent = "Uploading…";
    try {
        await apiUploadSubmission(currentStudentId, activeSubmissionOffice, file);
    } catch (err) {
        alert(err.message);
        submissionSubmitBtn.disabled = false;
        submissionSubmitBtn.textContent = "Submit for Review";
        return;
    }
    submissionSubmitBtn.disabled = false;
    submissionSubmitBtn.textContent = "Submit for Review";
    alert("Document submitted. The office will review it soon.");

    const student = await apiGetStudent(currentStudentId).catch(() => null);
    if (student) renderStudentDashboard(student);
    await openSubmissionModal(activeSubmissionOffice);
});

/* ---- OFFICE / ADMIN: Review Submission modal ---- */

const reviewModal = document.getElementById("reviewModal");
const reviewModalTitle = document.getElementById("reviewModalTitle");
const reviewModalSubtext = document.getElementById("reviewModalSubtext");
const reviewNoSubmission = document.getElementById("reviewNoSubmission");
const reviewSubmissionBox = document.getElementById("reviewSubmissionBox");
const reviewPreview = document.getElementById("reviewPreview");
const reviewMeta = document.getElementById("reviewMeta");
const reviewActions = document.getElementById("reviewActions");
const reviewApproveBtn = document.getElementById("reviewApproveBtn");
const reviewDenyBtn = document.getElementById("reviewDenyBtn");
const reviewDenyBox = document.getElementById("reviewDenyBox");
const reviewComment = document.getElementById("reviewComment");
const reviewDenySubmitBtn = document.getElementById("reviewDenySubmitBtn");
const reviewHistoryList = document.getElementById("reviewHistoryList");

let activeReviewStudentId = "";
let activeReviewOffice = "";
let activeReviewLatest = null;

async function openReviewModal(studentId, office) {
    activeReviewStudentId = studentId;
    activeReviewOffice = office;
    reviewModalTitle.textContent = `Review — ${office}`;
    reviewDenyBox.classList.add("hidden");
    reviewComment.value = "";

    let subs = [];
    try {
        subs = await apiGetSubmissions(studentId, office) || [];
    } catch (err) {
        return alert(err.message);
    }

    let student;
    try {
        student = await apiGetStudent(studentId);
    } catch (err) {
        student = null;
    }
    reviewModalSubtext.textContent = student ? fullName(student) : "";

    reviewHistoryList.innerHTML = submissionHistoryHtml(subs);
    activeReviewLatest = subs[0] || null;

    if (!activeReviewLatest) {
        reviewNoSubmission.classList.remove("hidden");
        reviewSubmissionBox.classList.add("hidden");
    } else {
        reviewNoSubmission.classList.add("hidden");
        reviewSubmissionBox.classList.remove("hidden");
        renderSubmissionPreview(reviewPreview, activeReviewLatest);
        reviewMeta.textContent = `${activeReviewLatest.original_name} — submitted ${new Date(activeReviewLatest.submitted_at).toLocaleString()}`;
        reviewActions.classList.toggle("hidden", activeReviewLatest.status !== "Pending");
    }

    reviewModal.classList.remove("hidden");
}

document.getElementById("reviewModalClose").onclick = () => reviewModal.classList.add("hidden");
reviewModal.addEventListener("click", e => { if (e.target === reviewModal) reviewModal.classList.add("hidden"); });

reviewApproveBtn.onclick = async () => {
    if (!activeReviewLatest) return;
    try {
        await apiReviewSubmission(activeReviewLatest.id, "approve");
    } catch (err) {
        return alert(err.message);
    }
    await openReviewModal(activeReviewStudentId, activeReviewOffice);
    renderDepartmentDashboard();
};

reviewDenyBtn.onclick = () => {
    reviewDenyBox.classList.remove("hidden");
};

reviewDenySubmitBtn.onclick = async () => {
    if (!activeReviewLatest) return;
    const comment = reviewComment.value.trim();
    if (!comment) return alert("Please explain why this document is being denied.");
    try {
        await apiReviewSubmission(activeReviewLatest.id, "deny", comment);
    } catch (err) {
        return alert(err.message);
    }
    await openReviewModal(activeReviewStudentId, activeReviewOffice);
    renderDepartmentDashboard();
};

/* =========================================================
   SHARED: search/filter helpers, stat cards, pagination
   ========================================================= */

function renderStats(container, students) {
    const total = students.length;
    const fullyCleared = students.filter(s => {
        const vals = Object.values(clearanceOf(s));
        return vals.length && vals.every(v => v === "Approved");
    }).length;
    container.innerHTML = `
        <div class="stat-card"><div class="stat-icon">👥</div><div><div class="stat-value">${total}</div><div class="stat-label">Registered Students</div></div></div>
        <div class="stat-card"><div class="stat-icon">✅</div><div><div class="stat-value">${fullyCleared}</div><div class="stat-label">Fully Cleared</div></div></div>
        <div class="stat-card"><div class="stat-icon">🕒</div><div><div class="stat-value">${total - fullyCleared}</div><div class="stat-label">Pending Clearance</div></div></div>
    `;
}

function clearanceSummaryText(clearance) {
    const values = Object.values(clearance);
    if (!values.length) return '<span class="mini-progress">—</span>';
    const done = values.filter(v => v === "Approved").length;
    return `<span class="mini-progress">${done}/${values.length} cleared</span>`;
}

// Slices a list to the given page and renders prev/next + "X–Y of Z" controls
// into the given container. onChange receives the newly requested page number.
function renderPaginationControls(container, total, page, pageSize, onChange) {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
    const endItem = Math.min(total, safePage * pageSize);

    container.innerHTML = `
        <button type="button" class="page-btn" id="${container.id}-prev" ${safePage <= 1 ? "disabled" : ""} aria-label="Previous page">‹</button>
        <span class="page-info">${startItem}–${endItem} of ${total}</span>
        <button type="button" class="page-btn" id="${container.id}-next" ${safePage >= totalPages ? "disabled" : ""} aria-label="Next page">›</button>
    `;

    document.getElementById(`${container.id}-prev`).onclick = () => onChange(safePage - 1);
    document.getElementById(`${container.id}-next`).onclick = () => onChange(safePage + 1);

    return safePage;
}

/* =========================================================
   SHARED DETAIL MODAL (used by Admin, plus the view-only
   button for Departments and Offices). "editable" lets the
   caller toggle EVERY office's status (super Admin only, and
   this doubles as an override for locked Dean/VP rows); offices
   and admin-role logins approve only their own column through
   the Review Submission modal instead.
   ========================================================= */

const detailModal = document.getElementById("detailModal");

async function openDetailModal(id, editable) {
    let student;
    try {
        student = await apiGetStudent(id);
    } catch (err) {
        return alert(err.message);
    }
    if (!student) return;

    const info = document.getElementById("modalInfoList");
    info.innerHTML = "";
    [
        ["Name", fullName(student)],
        ["Student ID", student.id],
        ["Department", student.department],
        ["Year Level", student.yearLevel],
        ["Address", addressText(student)],
        ["Contact Number", student.contact],
        ["Email", student.email],
        ["Registration Status", student.verified ? "Verified" : "Pending Verification"]
    ].forEach(([label, value]) => {
        info.insertAdjacentHTML("beforeend", `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`);
    });

    const clearance = clearanceOf(student);
    const unlocked = unlockedOf(student);
    const list = document.getElementById("modalClearanceList");
    const offices = Object.keys(clearance);

    list.innerHTML = offices.map(office => {
        const status = clearance[office];
        const isUnlocked = unlocked[office] !== false;
        const cls = !isUnlocked ? "locked" : (status === "Approved" ? "approved" : "");
        const label = !isUnlocked ? "Locked" : status;
        if (editable) {
            const overrideNote = !isUnlocked ? ' <small style="color:var(--muted);">(click to override)</small>' : "";
            return `<li><span>${escapeHtml(office)}</span>
                <span>
                    <button type="button" class="status-pill ${cls} toggle-status" style="border:0;cursor:pointer;"
                        data-office="${escapeHtml(office)}" data-id="${escapeHtml(student.id)}">${escapeHtml(label)}</button>${overrideNote}
                </span></li>`;
        }
        return `<li><span>${escapeHtml(office)}</span><span class="status-pill ${cls}">${escapeHtml(label)}</span></li>`;
    }).join("") || '<li><span>No clearance record found for this account.</span></li>';

    if (editable) {
        list.querySelectorAll(".toggle-status").forEach(btn => {
            btn.onclick = async () => {
                const office = btn.getAttribute("data-office");
                const studentId = btn.getAttribute("data-id");
                try {
                    await apiToggleClearance(studentId, office);
                } catch (err) {
                    return alert(err.message);
                }
                await openDetailModal(id, editable);
                if (document.getElementById("adminDashboardPage").classList.contains("active")) renderAdminTable();
            };
        });
    }

    detailModal.classList.remove("hidden");
}

document.getElementById("detailModalClose").onclick = () => detailModal.classList.add("hidden");
detailModal.addEventListener("click", e => { if (e.target === detailModal) detailModal.classList.add("hidden"); });

/* =========================================================
   ADMIN LOGIN + DASHBOARD
   Leaving the role dropdown blank ("Administrator") gives full
   oversight: view every student, filter by department, and
   override ANY clearance office (including locked ones) from
   the detail modal. Picking a role (Program Dean/Head, VP for
   Academics, VP for Finance) instead routes to the SAME shared
   Department/Office dashboard used by offices below, scoped to
   that one office/role column, with the same document review
   and unlock-gating behavior.
   ========================================================= */

let adminPage = 1;
let currentAdminRole = "";

document.getElementById("adminForm").onsubmit = async e => {
    e.preventDefault();
    const email = document.getElementById("adminEmail").value.trim().toLowerCase();
    const password = document.getElementById("adminPasswordInput").value;
    const role = document.getElementById("adminRole").value;

    try {
        await apiLoginAdmin(email, password);
    } catch (err) {
        return alert(err.message);
    }

    if (role) {
        currentSelection = role;
        currentLoginType = "office";
        document.getElementById("departmentDashName").textContent = role + " Dashboard";
        document.getElementById("departmentSidebarTitle").textContent = "Students Who Submitted Requirements";
        document.getElementById("departmentSidebarSubtext").textContent =
            `Every registered student is listed here. Rows stay Locked until the student finishes the other offices first. Approve or deny their ${role} requirement.`;
        document.getElementById("departmentSearch").value = "";
        departmentPage = 1;
        await renderDepartmentDashboard();
        e.target.reset();
        showPage("departmentDashboardPage");
        return;
    }

    currentAdminRole = "";
    document.getElementById("adminDashName").textContent = "Administrator Dashboard";
    document.getElementById("adminSearch").value = "";
    document.getElementById("adminDeptFilter").value = "";
    adminPage = 1;
    await renderAdminTable();
    e.target.reset();
    showPage("adminDashboardPage");
};

async function renderAdminTable() {
    const tbody = document.querySelector("#adminStudentTable tbody");
    let students;
    try {
        students = await apiGetStudents();
    } catch (err) {
        tbody.innerHTML = "";
        const empty = document.getElementById("adminEmptyState");
        empty.textContent = "Could not load students — check that the server and MySQL are running.";
        empty.classList.add("show");
        return;
    }

    const search = document.getElementById("adminSearch").value.trim().toLowerCase();
    const dept = document.getElementById("adminDeptFilter").value;

    const filtered = students.filter(s => {
        const matchesSearch = !search || fullName(s).toLowerCase().includes(search) || s.id.toLowerCase().includes(search);
        const matchesDept = !dept || s.department === dept;
        return matchesSearch && matchesDept;
    });

    renderStats(document.getElementById("adminStats"), students);

    adminPage = renderPaginationControls(
        document.getElementById("adminPagination"),
        filtered.length,
        adminPage,
        PAGE_SIZE,
        newPage => { adminPage = newPage; renderAdminTable(); }
    );
    const pageItems = filtered.slice((adminPage - 1) * PAGE_SIZE, adminPage * PAGE_SIZE);

    tbody.innerHTML = "";
    document.getElementById("adminEmptyState").textContent = "No students have registered yet.";
    document.getElementById("adminEmptyState").classList.toggle("show", filtered.length === 0);

    pageItems.forEach(s => {
        const row = document.createElement("tr");
        row.innerHTML = `
            <td>${escapeHtml(fullName(s))}</td>
            <td>${escapeHtml(s.id)}</td>
            <td>${escapeHtml(s.department)}</td>
            <td>${escapeHtml(s.yearLevel)}</td>
            <td>${escapeHtml(s.contact)}</td>
            <td>${escapeHtml(s.email)}</td>
            <td>${clearanceSummaryText(clearanceOf(s))}</td>
            <td><button type="button" class="view-btn" data-id="${escapeHtml(s.id)}">View</button></td>
        `;
        tbody.appendChild(row);
    });

    tbody.querySelectorAll(".view-btn").forEach(btn => {
        btn.onclick = () => openDetailModal(btn.getAttribute("data-id"), true);
    });
}

document.getElementById("adminSearch").addEventListener("input", () => { adminPage = 1; renderAdminTable(); });
document.getElementById("adminDeptFilter").addEventListener("change", () => { adminPage = 1; renderAdminTable(); });

/* =========================================================
   DEPARTMENT / OFFICE LOGIN + SHARED DASHBOARD

   Three very different roles share one login flow and one
   dashboard page, branching on what was selected:

   - DEPARTMENT (CETE, CTE, CBMA, CCJE, CAS): can only
     monitor/view student info, verify newly registered
     accounts, and delete accounts. They do NOT approve
     clearance for any office.

   - OFFICE (SADO, Sports Development Director/Coordinator,
     CHSO, SOCI, Guidance Counselor, Librarian, Registrar) AND
     the 3 admin roles (Program Dean/Head, VP for Academics,
     VP for Finance, entered via the Administrator login's role
     dropdown): sees every student and can review documents +
     approve/deny ONLY their own office's clearance column. Rows
     for a student who hasn't unlocked that office yet show
     "Locked" instead of a Review control.
   ========================================================= */

let currentSelection = "";   // the department or office/role name that logged in
let currentLoginType = "";   // "department" | "office"
let departmentPage = 1;

document.getElementById("departmentForm").onsubmit = async e => {
    e.preventDefault();
    const selection = document.getElementById("departmentSelect").value;
    const id = document.getElementById("departmentId").value.trim().toLowerCase();
    const password = document.getElementById("departmentPassword").value;

    if (!selection) return alert("Please select your department / office.");

    const isDepartment = DEPARTMENTS.includes(selection);
    const isOffice = OFFICE_LOGIN_OFFICES.includes(selection);

    try {
        await apiLoginDepartment(selection, id, password);
    } catch (err) {
        return alert(err.message);
    }

    currentSelection = selection;
    currentLoginType = isDepartment ? "department" : (isOffice ? "office" : "department");

    if (currentLoginType === "department") {
        document.getElementById("departmentDashName").textContent = selection + " Department Dashboard";
        document.getElementById("departmentSidebarTitle").textContent = "Students in Your Department";
        document.getElementById("departmentSidebarSubtext").textContent =
            "Only students who registered under this department are listed here. You can monitor their info, verify new accounts, and delete accounts.";
    } else {
        document.getElementById("departmentDashName").textContent = selection + " Office Dashboard";
        document.getElementById("departmentSidebarTitle").textContent = "Students Who Submitted Requirements";
        document.getElementById("departmentSidebarSubtext").textContent =
            `Every registered student is listed here. Review the document/picture they submit and approve or deny their ${selection} clearance requirement.`;
    }

    document.getElementById("departmentSearch").value = "";
    departmentPage = 1;
    await renderDepartmentDashboard();
    e.target.reset();
    showPage("departmentDashboardPage");
};

function buildDepartmentTableHead() {
    const row = document.getElementById("departmentTableHeadRow");
    if (currentLoginType === "department") {
        row.innerHTML = `
            <th>Name</th>
            <th>Student ID</th>
            <th>Year Level</th>
            <th>Contact Number</th>
            <th>Email</th>
            <th>Clearance</th>
            <th>Verification</th>
            <th></th>
        `;
    } else {
        row.innerHTML = `
            <th>Name</th>
            <th>Student ID</th>
            <th>Department</th>
            <th>Year Level</th>
            <th>Contact Number</th>
            <th>Email</th>
            <th>${escapeHtml(currentSelection)} Status</th>
            <th></th>
        `;
    }
}

async function renderDepartmentDashboard() {
    buildDepartmentTableHead();

    const tbody = document.querySelector("#departmentStudentTable tbody");
    let students;
    try {
        // Departments only ever see their own students; offices/admin
        // roles see everyone, since office requirements aren't tied to
        // one academic department.
        students = currentLoginType === "department" ? await apiGetStudents(currentSelection) : await apiGetStudents();
    } catch (err) {
        tbody.innerHTML = "";
        const empty = document.getElementById("departmentEmptyState");
        empty.textContent = "Could not load students — check that the server and MySQL are running.";
        empty.classList.add("show");
        return;
    }

    const search = document.getElementById("departmentSearch").value.trim().toLowerCase();
    const filtered = students.filter(s => !search || fullName(s).toLowerCase().includes(search) || s.id.toLowerCase().includes(search));

    renderStats(document.getElementById("departmentStats"), students);

    departmentPage = renderPaginationControls(
        document.getElementById("departmentPagination"),
        filtered.length,
        departmentPage,
        PAGE_SIZE,
        newPage => { departmentPage = newPage; renderDepartmentDashboard(); }
    );
    const pageItems = filtered.slice((departmentPage - 1) * PAGE_SIZE, departmentPage * PAGE_SIZE);

    tbody.innerHTML = "";
    document.getElementById("departmentEmptyState").textContent = currentLoginType === "department"
        ? "No students registered under this department yet."
        : "No students have registered yet.";
    document.getElementById("departmentEmptyState").classList.toggle("show", filtered.length === 0);

    pageItems.forEach(s => {
        const row = document.createElement("tr");

        if (currentLoginType === "department") {
            const verifiedPill = s.verified
                ? '<span class="status-pill approved">Verified</span>'
                : '<span class="status-pill">Pending</span>';
            row.innerHTML = `
                <td>${escapeHtml(fullName(s))}</td>
                <td>${escapeHtml(s.id)}</td>
                <td>${escapeHtml(s.yearLevel)}</td>
                <td>${escapeHtml(s.contact)}</td>
                <td>${escapeHtml(s.email)}</td>
                <td>${clearanceSummaryText(clearanceOf(s))}</td>
                <td>${verifiedPill}</td>
                <td class="action-buttons">
                    <button type="button" class="view-btn" data-id="${escapeHtml(s.id)}">View</button>
                    <button type="button" class="verify-btn" data-id="${escapeHtml(s.id)}">${s.verified ? "Unverify" : "Verify"}</button>
                    <button type="button" class="delete-btn" data-id="${escapeHtml(s.id)}">Delete</button>
                </td>
            `;
        } else {
            const status = clearanceOf(s)[currentSelection] || "Pending";
            const isUnlocked = unlockedOf(s)[currentSelection] !== false;
            const cls = !isUnlocked ? "locked" : (status === "Approved" ? "approved" : "");
            const label = !isUnlocked ? "Locked" : status;
            const statusHtml = isUnlocked
                ? `<button type="button" class="status-pill ${cls} review-btn" style="border:0;cursor:pointer;" data-id="${escapeHtml(s.id)}">${escapeHtml(label)}</button>`
                : `<span class="status-pill ${cls}">${escapeHtml(label)}</span>`;
            row.innerHTML = `
                <td>${escapeHtml(fullName(s))}</td>
                <td>${escapeHtml(s.id)}</td>
                <td>${escapeHtml(s.department)}</td>
                <td>${escapeHtml(s.yearLevel)}</td>
                <td>${escapeHtml(s.contact)}</td>
                <td>${escapeHtml(s.email)}</td>
                <td>${statusHtml}</td>
                <td class="action-buttons">
                    <button type="button" class="view-btn" data-id="${escapeHtml(s.id)}">View</button>
                </td>
            `;
        }

        tbody.appendChild(row);
    });

    tbody.querySelectorAll(".view-btn").forEach(btn => {
        btn.onclick = () => openDetailModal(btn.getAttribute("data-id"), false);
    });

    tbody.querySelectorAll(".verify-btn").forEach(btn => {
        btn.onclick = async () => {
            try {
                await apiToggleVerified(btn.getAttribute("data-id"));
            } catch (err) {
                return alert(err.message);
            }
            renderDepartmentDashboard();
        };
    });

    tbody.querySelectorAll(".delete-btn").forEach(btn => {
        btn.onclick = async () => {
            const id = btn.getAttribute("data-id");
            if (!confirm(`Delete student ${id}? This permanently removes their account and clearance records.`)) return;
            try {
                await apiDeleteStudent(id);
            } catch (err) {
                return alert(err.message);
            }
            renderDepartmentDashboard();
        };
    });

    tbody.querySelectorAll(".review-btn").forEach(btn => {
        btn.onclick = () => openReviewModal(btn.getAttribute("data-id"), currentSelection);
    });
}

document.getElementById("departmentSearch").addEventListener("input", () => { departmentPage = 1; renderDepartmentDashboard(); });
