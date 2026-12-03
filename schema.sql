-- ============================================================
-- ClearSync database schema (original + AI additions)
-- Run this whole file in MySQL Workbench (File > Open SQL Script,
-- then the lightning-bolt "Execute" button), or paste it into a
-- new query tab against your local server and execute it.
--
-- Safe to re-run: every statement below checks for existence
-- first, so running this script again on a database that
-- already has these tables/columns/indexes will NOT throw errors.
-- This single file replaces BOTH the old schema.sql and schema_ai.sql.
-- ============================================================

CREATE DATABASE IF NOT EXISTS clearsync
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE clearsync;

-- One row per registered student.
CREATE TABLE IF NOT EXISTS students (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    student_id      VARCHAR(20)  NOT NULL UNIQUE,   -- what they type at login
    first_name      VARCHAR(100) NOT NULL,
    middle_name     VARCHAR(100) NULL,
    last_name       VARCHAR(100) NOT NULL,
    department      VARCHAR(10)  NOT NULL,          -- CETE / CTE / CBMA / CCJE / CAS
    year_level      VARCHAR(20)  NOT NULL DEFAULT '1st Year', -- 1st Year .. 4th Year
    region          VARCHAR(150) NULL,
    province        VARCHAR(150) NULL,
    city            VARCHAR(150) NULL,
    barangay        VARCHAR(150) NULL,
    zip             VARCHAR(4)   NULL,
    contact         VARCHAR(11)  NOT NULL,
    email           VARCHAR(150) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,          -- bcrypt hash, never plain text
    verified        TINYINT(1)   NOT NULL DEFAULT 0, -- set true once the student's department reviews the registration
    created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

-- One row per (student, clearance office) pair. Created automatically
-- for all 10 offices the moment a student registers.
CREATE TABLE IF NOT EXISTS clearance (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    student_id   VARCHAR(20) NOT NULL,
    office       VARCHAR(150) NOT NULL,
    status       ENUM('Pending','Approved') NOT NULL DEFAULT 'Pending',
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_student_office (student_id, office),
    FOREIGN KEY (student_id) REFERENCES students(student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- One row per document/picture a student submits to a specific
-- clearance office. A student can submit more than once (e.g. after
-- being denied and resubmitting) — every attempt is kept as history,
-- and whoever reviews it only needs to look at the newest row for a
-- given (student_id, office) pair.
-- The ai_* columns hold the AI document-check result shown to the
-- signatory. They are advisory only; the signatory decides.
CREATE TABLE IF NOT EXISTS submissions (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    student_id    VARCHAR(20)  NOT NULL,
    office        VARCHAR(150) NOT NULL,
    original_name VARCHAR(255) NOT NULL,
    stored_name   VARCHAR(255) NOT NULL,             -- randomized filename actually saved on disk
    mime_type     VARCHAR(100) NOT NULL,
    status        ENUM('Pending','Approved','Denied') NOT NULL DEFAULT 'Pending',
    comment       TEXT NULL,                         -- reason for denial, shown to the student
    ai_verdict    VARCHAR(30)  NULL,                 -- looks_complete | possible_issues | unreadable
    ai_summary    TEXT NULL,
    ai_issues     TEXT NULL,                         -- JSON array of short issue strings
    submitted_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reviewed_at   TIMESTAMP NULL,
    FOREIGN KEY (student_id) REFERENCES students(student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- Requirements each office/role wants from students. The AI assistant
-- and the AI document check read ONLY from this table. Edited by the
-- Administrator ("Manage Office Requirements").
CREATE TABLE IF NOT EXISTS office_requirements (
    office        VARCHAR(150) PRIMARY KEY,
    requirements  TEXT NOT NULL,
    updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- In-system notifications shown to students (submitted / approved /
-- returned / reminder).
CREATE TABLE IF NOT EXISTS notifications (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    student_id  VARCHAR(20)  NOT NULL,
    kind        VARCHAR(20)  NOT NULL,
    office      VARCHAR(150) NULL,
    message     TEXT NOT NULL,
    is_read     TINYINT(1) NOT NULL DEFAULT 0,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES students(student_id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- ------------------------------------------------------------
-- Upgrade helpers for databases created BEFORE these columns
-- existed. One generic procedure adds any missing column, so
-- already-registered students and submissions are never lost.
-- ------------------------------------------------------------

DROP PROCEDURE IF EXISTS clearsync_add_column_if_missing;

DELIMITER //
CREATE PROCEDURE clearsync_add_column_if_missing(
    IN tbl_name VARCHAR(64),
    IN col_name VARCHAR(64),
    IN col_ddl  VARCHAR(255)
)
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = tbl_name
          AND column_name = col_name
    ) THEN
        SET @sql = CONCAT('ALTER TABLE ', tbl_name, ' ADD COLUMN ', col_name, ' ', col_ddl);
        PREPARE stmt FROM @sql;
        EXECUTE stmt;
        DEALLOCATE PREPARE stmt;
    END IF;
END //
DELIMITER ;

-- students: year level and the department verify/reject workflow.
-- Existing rows default to unverified (0) — click Verify on each
-- department dashboard for students you want to mark as reviewed.
CALL clearsync_add_column_if_missing('students', 'year_level', "VARCHAR(20) NOT NULL DEFAULT '1st Year' AFTER department");
CALL clearsync_add_column_if_missing('students', 'verified',   'TINYINT(1) NOT NULL DEFAULT 0 AFTER password_hash');

-- submissions: AI document-check result.
CALL clearsync_add_column_if_missing('submissions', 'ai_verdict', 'VARCHAR(30) NULL');
CALL clearsync_add_column_if_missing('submissions', 'ai_summary', 'TEXT NULL');
CALL clearsync_add_column_if_missing('submissions', 'ai_issues',  'TEXT NULL');

DROP PROCEDURE IF EXISTS clearsync_add_column_if_missing;

-- ------------------------------------------------------------
-- Indexes below are wrapped in a small procedure so the script
-- can be re-run safely even on MySQL versions that don't
-- support "CREATE INDEX IF NOT EXISTS" (pre-8.0.29).
-- ------------------------------------------------------------

DROP PROCEDURE IF EXISTS clearsync_add_index_if_missing;

DELIMITER //
CREATE PROCEDURE clearsync_add_index_if_missing(
    IN idx_name   VARCHAR(64),
    IN tbl_name   VARCHAR(64),
    IN idx_sql    VARCHAR(255)
)
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.statistics
        WHERE table_schema = DATABASE()
          AND table_name = tbl_name
          AND index_name = idx_name
    ) THEN
        SET @sql = idx_sql;
        PREPARE stmt FROM @sql;
        EXECUTE stmt;
        DEALLOCATE PREPARE stmt;
    END IF;
END //
DELIMITER ;

CALL clearsync_add_index_if_missing(
    'idx_students_department', 'students',
    'CREATE INDEX idx_students_department ON students(department)'
);

CALL clearsync_add_index_if_missing(
    'idx_students_name', 'students',
    'CREATE INDEX idx_students_name ON students(last_name, first_name)'
);

CALL clearsync_add_index_if_missing(
    'idx_submissions_student_office', 'submissions',
    'CREATE INDEX idx_submissions_student_office ON submissions(student_id, office, submitted_at)'
);

CALL clearsync_add_index_if_missing(
    'idx_submissions_office', 'submissions',
    'CREATE INDEX idx_submissions_office ON submissions(office)'
);

-- Speeds up the notification bell and the hourly reminder job.
CALL clearsync_add_index_if_missing(
    'idx_notifications_student', 'notifications',
    'CREATE INDEX idx_notifications_student ON notifications(student_id, is_read, created_at)'
);

DROP PROCEDURE IF EXISTS clearsync_add_index_if_missing;

-- ------------------------------------------------------------
-- SAMPLE requirements so the AI assistant has something to
-- answer from. Replace these with the real ones from the
-- Administrator dashboard ("Manage Office Requirements").
-- INSERT IGNORE means re-running never overwrites your edits.
-- ------------------------------------------------------------

INSERT IGNORE INTO office_requirements (office, requirements) VALUES
('Student Affairs & Development Office (SADO)', 'SAMPLE: Photocopy of school ID and proof of attendance in required student activities.'),
('Sports Development Director/Coordinator', 'SAMPLE: Signed equipment return slip or proof of no borrowed sports equipment.'),
('College Health Services Office (CHSO)', 'SAMPLE: Health clearance slip or medical record update.'),
('Social Orientation & Community Involvement (SOCI)', 'SAMPLE: Certificate of participation in community involvement activities.'),
('Guidance Counselor', 'SAMPLE: Signed guidance exit form or counseling attendance record.'),
('Librarian', 'SAMPLE: Library clearance slip showing no unreturned books or unpaid fines.'),
('Program Dean/Head', 'SAMPLE: Photo of the filled-out departmental clearance form.'),
('VP for Academics', 'SAMPLE: Photo of the academic clearance form with Program Dean/Head signature.'),
('VP for Finance', 'SAMPLE: Official receipt or statement showing no outstanding balance.'),
('Registrar', 'SAMPLE: Photocopy of registration form for the current semester.');