
require("dotenv").config();
const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const pool = require("./db");
const ai = require("./ai");                       // <-- AI EDIT A: load the AI module
 
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
 
const PORT = process.env.PORT || 3000;
 
// The 10 clearance offices every new student gets a "Pending" row for.
// The first 7 are approved by whichever office logs in through the
// Department/Office portal; the last 3 (Program Dean/Head, VP for
// Academics, VP for Finance) are approved by the Administrator.
const CLEARANCE_OFFICES = [
    "Student Affairs & Development Office (SADO)",
    "Sports Development Director/Coordinator",
    "College Health Services Office (CHSO)",
    "Social Orientation & Community Involvement (SOCI)",
    "Guidance Counselor",
    "Librarian",
    "Program Dean/Head",
    "VP for Academics",
    "VP for Finance",
    "Registrar"
];
 
// Kept simple on purpose, same as the old front-end-only version.
// Move these to real accounts (a staff_accounts table) later if needed.
const ADMIN_CREDENTIALS = { email: "admin", password: "admin" };
const DEPARTMENT_CREDENTIALS = { id: "department", password: "department" };
 
/* =========================================================
   DEAN / VP UNLOCK GATING
   - The 6 offices below (everything except Registrar) must ALL
     be Approved before Program Dean/Head opens up for a student.
   - Once Program Dean/Head approves that student, VP for
     Academics and VP for Finance both open up for them.
   - Registrar and the 6 gate offices are always open.
   ========================================================= */
 
const GATE_OFFICES = [
    "Student Affairs & Development Office (SADO)",
    "Sports Development Director/Coordinator",
    "College Health Services Office (CHSO)",
    "Social Orientation & Community Involvement (SOCI)",
    "Guidance Counselor",
    "Librarian"
];
 
function computeUnlocked(clearance) {
    const gateDone = GATE_OFFICES.every(o => clearance[o] === "Approved");
    const deanDone = clearance["Program Dean/Head"] === "Approved";
 
    const unlocked = {};
    CLEARANCE_OFFICES.forEach(o => { unlocked[o] = true; });
    unlocked["Program Dean/Head"] = gateDone;
    unlocked["VP for Academics"] = gateDone && deanDone;
    unlocked["VP for Finance"] = gateDone && deanDone;
    return unlocked;
}
 
/* =========================================================
   FILE UPLOADS — student-submitted documents/pictures, one
   per office, stored on disk under /uploads with a randomized
   filename. Served back out at /uploads/<storedName>.
   ========================================================= */
 
const UPLOAD_DIR = path.join(__dirname, "uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use("/uploads", express.static(UPLOAD_DIR));
 
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
 
const upload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => cb(null, UPLOAD_DIR),
        filename: (req, file, cb) => {
            const ext = path.extname(file.originalname).slice(0, 10);
            cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`);
        }
    }),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
    fileFilter: (req, file, cb) => {
        if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
            return cb(new Error("Only JPG, PNG, WEBP or PDF files are allowed."));
        }
        cb(null, true);
    }
});
 
// Converts a DB row (snake_case) + its clearance object into the
// camelCase shape the front-end already expects.
function toClientStudent(row, clearance) {
    const safeClearance = clearance || {};
    return {
        id: row.student_id,
        firstName: row.first_name,
        middleName: row.middle_name,
        lastName: row.last_name,
        department: row.department,
        yearLevel: row.year_level,
        region: row.region,
        province: row.province,
        city: row.city,
        barangay: row.barangay,
        zip: row.zip,
        contact: row.contact,
        email: row.email,
        verified: !!row.verified,
        clearance: safeClearance,
        unlocked: computeUnlocked(safeClearance)
    };
}
 
async function fetchClearance(studentId) {
    const [rows] = await pool.query(
        "SELECT office, status FROM clearance WHERE student_id = ?",
        [studentId]
    );
    const clearance = {};
    rows.forEach(r => { clearance[r.office] = r.status; });
    return clearance;
}
 
async function fetchStudentByStudentId(studentId) {
    const [rows] = await pool.query(
        "SELECT * FROM students WHERE student_id = ?",
        [studentId]
    );
    if (!rows.length) return null;
    const clearance = await fetchClearance(studentId);
    return toClientStudent(rows[0], clearance);
}
 
/* =========================================================
   REGISTRATION — new accounts start unverified (verified = 0)
   until the department they registered under reviews them.
   ========================================================= */
 
app.post("/api/register", async (req, res) => {
    const {
        firstName, middleName, lastName, id, department, yearLevel,
        region, province, city, barangay, zip,
        contact, email, password
    } = req.body || {};
 
    if (!firstName || !lastName || !id || !department || !yearLevel || !contact || !email || !password) {
        return res.status(400).json({ error: "Missing required registration fields." });
    }
 
    try {
        const [existingId] = await pool.query(
            "SELECT id FROM students WHERE student_id = ?", [id]
        );
        if (existingId.length) {
            return res.status(409).json({ error: "A student with that Student ID is already registered." });
        }
 
        const [existingEmail] = await pool.query(
            "SELECT id FROM students WHERE email = ?", [email]
        );
        if (existingEmail.length) {
            return res.status(409).json({ error: "That email is already registered to another account." });
        }
 
        const passwordHash = await bcrypt.hash(password, 10);
 
        await pool.query(
            `INSERT INTO students
                (student_id, first_name, middle_name, last_name, department, year_level,
                 region, province, city, barangay, zip, contact, email, password_hash, verified)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
            [id, firstName, middleName || null, lastName, department, yearLevel,
             region || null, province || null, city || null, barangay || null, zip,
             contact, email, passwordHash]
        );
 
        const clearanceRows = CLEARANCE_OFFICES.map(office => [id, office]);
        await pool.query(
            "INSERT INTO clearance (student_id, office) VALUES ?",
            [clearanceRows]
        );
 
        res.json({ ok: true });
    } catch (err) {
        console.error("Register error:", err);
        res.status(500).json({ error: "Registration failed. Please try again." });
    }
});
 
/* =========================================================
   LOGIN
   ========================================================= */
 
app.post("/api/login/student", async (req, res) => {
    const { id, password } = req.body || {};
    try {
        const [rows] = await pool.query("SELECT * FROM students WHERE student_id = ?", [id]);
        if (!rows.length) return res.status(401).json({ error: "Invalid Student ID or password." });
 
        const match = await bcrypt.compare(password || "", rows[0].password_hash);
        if (!match) return res.status(401).json({ error: "Invalid Student ID or password." });
 
        const clearance = await fetchClearance(id);
        res.json(toClientStudent(rows[0], clearance));
    } catch (err) {
        console.error("Student login error:", err);
        res.status(500).json({ error: "Login failed. Please try again." });
    }
});
 
app.post("/api/login/admin", (req, res) => {
    const { email, password } = req.body || {};
    if (email !== ADMIN_CREDENTIALS.email || password !== ADMIN_CREDENTIALS.password) {
        return res.status(401).json({ error: "Invalid administrator credentials." });
    }
    res.json({ ok: true });
});
 
// One shared login used by every Department (CETE, CTE, CBMA, CCJE, CAS)
// AND every Office (SADO, Sports Development Director/Coordinator, CHSO,
// SOCI, Guidance Counselor, Librarian, Registrar). The front-end decides
// what dashboard/actions to show based on which name was selected.
app.post("/api/login/department", (req, res) => {
    const { department, id, password } = req.body || {};
    if (!department) return res.status(400).json({ error: "Please select your department / office." });
    if (id !== DEPARTMENT_CREDENTIALS.id || password !== DEPARTMENT_CREDENTIALS.password) {
        return res.status(401).json({ error: "Invalid Department / Office ID or password." });
    }
    res.json({ ok: true, department });
});
 
/* =========================================================
   STUDENT DATA (admin + department/office dashboards)
   ========================================================= */
 
app.get("/api/students", async (req, res) => {
    const { department } = req.query;
    try {
        let query = "SELECT * FROM students";
        const params = [];
        if (department) {
            query += " WHERE department = ?";
            params.push(department);
        }
        query += " ORDER BY last_name, first_name";
 
        const [students] = await pool.query(query, params);
        if (!students.length) return res.json([]);
 
        const ids = students.map(s => s.student_id);
        const [clearanceRows] = await pool.query(
            "SELECT student_id, office, status FROM clearance WHERE student_id IN (?)",
            [ids]
        );
        const byStudent = {};
        clearanceRows.forEach(c => {
            (byStudent[c.student_id] ||= {})[c.office] = c.status;
        });
 
        res.json(students.map(s => toClientStudent(s, byStudent[s.student_id])));
    } catch (err) {
        console.error("List students error:", err);
        res.status(500).json({ error: "Could not load students." });
    }
});
 
app.get("/api/students/:id", async (req, res) => {
    try {
        const student = await fetchStudentByStudentId(req.params.id);
        if (!student) return res.status(404).json({ error: "Student not found." });
        res.json(student);
    } catch (err) {
        console.error("Get student error:", err);
        res.status(500).json({ error: "Could not load student." });
    }
});
 
app.patch("/api/students/:id/clearance", async (req, res) => {
    const { office } = req.body || {};
    if (!office) return res.status(400).json({ error: "Missing office." });
 
    try {
        const [rows] = await pool.query(
            "SELECT status FROM clearance WHERE student_id = ? AND office = ?",
            [req.params.id, office]
        );
        if (!rows.length) return res.status(404).json({ error: "Clearance record not found." });
 
        const newStatus = rows[0].status === "Approved" ? "Pending" : "Approved";
        await pool.query(
            "UPDATE clearance SET status = ? WHERE student_id = ? AND office = ?",
            [newStatus, req.params.id, office]
        );
        res.json({ status: newStatus });
    } catch (err) {
        console.error("Toggle clearance error:", err);
        res.status(500).json({ error: "Could not update clearance." });
    }
});
 
// Toggles a student's registration verification. Only the department
// dashboard exposes this — offices and admin never see this control.
app.patch("/api/students/:id/verify", async (req, res) => {
    try {
        const [rows] = await pool.query(
            "SELECT verified FROM students WHERE student_id = ?", [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ error: "Student not found." });
 
        const newVerified = rows[0].verified ? 0 : 1;
        await pool.query(
            "UPDATE students SET verified = ? WHERE student_id = ?",
            [newVerified, req.params.id]
        );
        res.json({ verified: !!newVerified });
    } catch (err) {
        console.error("Toggle verified error:", err);
        res.status(500).json({ error: "Could not update verification status." });
    }
});
 
// Deletes a student account. The clearance/submissions tables' foreign
// keys are ON DELETE CASCADE, so their rows are removed automatically.
app.delete("/api/students/:id", async (req, res) => {
    try {
        const [result] = await pool.query(
            "DELETE FROM students WHERE student_id = ?", [req.params.id]
        );
        if (!result.affectedRows) return res.status(404).json({ error: "Student not found." });
        res.json({ ok: true });
    } catch (err) {
        console.error("Delete student error:", err);
        res.status(500).json({ error: "Could not delete student." });
    }
});
 
/* =========================================================
   DOCUMENT SUBMISSIONS — a student uploads a document/picture
   for one office; that office (or the matching admin role)
   reviews it and approves or denies it with a comment; the
   student can resubmit after a denial. Approving a submission
   flips the matching clearance row to Approved automatically;
   denying (or a fresh resubmission) keeps/returns it to Pending.
   ========================================================= */
 
app.get("/api/students/:id/submissions", async (req, res) => {
    try {
        let query = "SELECT * FROM submissions WHERE student_id = ?";
        const params = [req.params.id];
        if (req.query.office) {
            query += " AND office = ?";
            params.push(req.query.office);
        }
        query += " ORDER BY submitted_at DESC";
        const [rows] = await pool.query(query, params);
        res.json(rows);
    } catch (err) {
        console.error("Fetch submissions error:", err);
        res.status(500).json({ error: "Could not load submissions." });
    }
});
 
app.post("/api/students/:id/submissions", (req, res) => {
    upload.single("file")(req, res, async err => {
        if (err) return res.status(400).json({ error: err.message || "Upload failed." });
 
        const studentId = req.params.id;
        const { office } = req.body || {};
        if (!office) return res.status(400).json({ error: "Missing office." });
        if (!req.file) return res.status(400).json({ error: "Please choose a file to upload." });
 
        try {
            const student = await fetchStudentByStudentId(studentId);
            if (!student) return res.status(404).json({ error: "Student not found." });
            if (!Object.prototype.hasOwnProperty.call(student.clearance, office)) {
                return res.status(400).json({ error: "Unknown clearance office." });
            }
            if (student.clearance[office] === "Approved") {
                return res.status(400).json({ error: "This office has already approved your clearance." });
            }
            if (!student.unlocked[office]) {
                return res.status(403).json({ error: "This office is still locked for you. Complete the other offices' requirements first." });
            }
 
            await pool.query(
                `INSERT INTO submissions (student_id, office, original_name, stored_name, mime_type, status)
                 VALUES (?,?,?,?,?, 'Pending')`,
                [studentId, office, req.file.originalname, req.file.filename, req.file.mimetype]
            );
 
            // A fresh submission always goes back to Pending review.
            await pool.query(
                "UPDATE clearance SET status = 'Pending' WHERE student_id = ? AND office = ?",
                [studentId, office]
            );
 
            // <-- AI EDIT B: notify the student that the document was received
            await ai.notify(pool, studentId, "submitted", office,
                `Your document for ${office} was submitted and is waiting for review.`);
 
            res.json({ ok: true });
        } catch (dbErr) {
            console.error("Submission upload error:", dbErr);
            res.status(500).json({ error: "Upload failed. Please try again." });
        }
    });
});
 
app.patch("/api/submissions/:id/review", async (req, res) => {
    const { action, comment } = req.body || {};
    if (!["approve", "deny"].includes(action)) {
        return res.status(400).json({ error: "Invalid review action." });
    }
    if (action === "deny" && !(comment || "").trim()) {
        return res.status(400).json({ error: "Please add a comment explaining why the document was denied." });
    }
 
    try {
        const [rows] = await pool.query("SELECT * FROM submissions WHERE id = ?", [req.params.id]);
        if (!rows.length) return res.status(404).json({ error: "Submission not found." });
        const submission = rows[0];
        const newStatus = action === "approve" ? "Approved" : "Denied";
 
        await pool.query(
            "UPDATE submissions SET status = ?, comment = ?, reviewed_at = NOW() WHERE id = ?",
            [newStatus, action === "deny" ? comment.trim() : null, req.params.id]
        );
 
        await pool.query(
            "UPDATE clearance SET status = ? WHERE student_id = ? AND office = ?",
            [action === "approve" ? "Approved" : "Pending", submission.student_id, submission.office]
        );
 
        // <-- AI EDIT C: notify the student of the signatory's decision
        await ai.notify(pool, submission.student_id,
            action === "approve" ? "approved" : "returned", submission.office,
            action === "approve"
                ? `Your ${submission.office} document was approved.`
                : `Your ${submission.office} document was returned: ${comment.trim()}`);
 
        res.json({ ok: true, status: newStatus });
    } catch (err) {
        console.error("Review submission error:", err);
        res.status(500).json({ error: "Could not save the review." });
    }
});
 
// <-- AI EDIT D: registers /api/ai/* routes, notifications and requirements.
// Must stay ABOVE the error handler and app.listen below.
ai.register(app, pool, { computeUnlocked });
 
// Catches multer/other thrown errors that skip past normal try/catch.
app.use((err, req, res, next) => {
    if (err) {
        console.error("Unhandled error:", err.message);
        return res.status(400).json({ error: err.message || "Something went wrong." });
    }
    next();
});
 
app.listen(PORT, () => {
    console.log(`ClearSync server running at http://localhost:${PORT}`);
});
