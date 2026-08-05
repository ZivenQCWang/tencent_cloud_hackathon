-- CareLoop AI Database Schema
-- Compatible with MySQL / TDSQL-C
-- For prototype: SQLite is used locally, migrate this DDL to MySQL for production

CREATE TABLE IF NOT EXISTS caregivers (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    contact_method VARCHAR(50) NOT NULL, -- 'slack', 'discord', 'telegram', 'email', 'sms'
    contact_value VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS patients (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    timezone VARCHAR(50) DEFAULT 'Asia/Singapore',
    caregiver_id VARCHAR(36) NOT NULL,
    baseline_notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (caregiver_id) REFERENCES caregivers(id)
);

CREATE TABLE IF NOT EXISTS sessions (
    id VARCHAR(36) PRIMARY KEY,
    patient_id VARCHAR(36) NOT NULL,
    started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMP,
    transcript_url TEXT, -- COS URL or local path for prototype
    audio_url TEXT,      -- COS URL or local path for prototype
    transcript_text TEXT, -- Full transcript stored inline for fast querying
    status VARCHAR(50) DEFAULT 'in_progress', -- 'in_progress', 'completed', 'failed'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (patient_id) REFERENCES patients(id)
);

CREATE TABLE IF NOT EXISTS scores (
    id VARCHAR(36) PRIMARY KEY,
    session_id VARCHAR(36) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    scored_at DATE NOT NULL,
    sentiment_score DECIMAL(3,2) NOT NULL, -- -1.0 to 1.0
    sentiment_rationale VARCHAR(500) NOT NULL,
    memory_score DECIMAL(3,2) NOT NULL, -- 0.0 to 1.0 (1.0 = perfect retention)
    memory_rationale VARCHAR(500) NOT NULL,
    medication_confirmed VARCHAR(20) NOT NULL, -- 'yes', 'no', 'unclear'
    medication_rationale VARCHAR(500) NOT NULL,
    raw_rationale_json TEXT NOT NULL, -- Full structured output from Agent 2
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id),
    FOREIGN KEY (patient_id) REFERENCES patients(id)
);

CREATE TABLE IF NOT EXISTS alerts (
    id VARCHAR(36) PRIMARY KEY,
    patient_id VARCHAR(36) NOT NULL,
    triggered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    type VARCHAR(50) NOT NULL, -- 'med_miss', 'cognitive_decline', 'mood_drop', 'system'
    detail TEXT NOT NULL,
    severity VARCHAR(20) DEFAULT 'medium', -- 'low', 'medium', 'high', 'critical'
    resolved BOOLEAN DEFAULT FALSE,
    resolved_at TIMESTAMP,
    resolved_by VARCHAR(255), -- caregiver name or 'system'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (patient_id) REFERENCES patients(id)
);

CREATE TABLE IF NOT EXISTS appointments (
    id VARCHAR(36) PRIMARY KEY,
    patient_id VARCHAR(36) NOT NULL,
    scheduled_at TIMESTAMP NOT NULL,
    status VARCHAR(50) DEFAULT 'scheduled', -- 'scheduled', 'completed', 'cancelled', 'no_show'
    source VARCHAR(50) DEFAULT 'auto', -- 'auto' (Agent 3), 'manual' (caregiver)
    reason VARCHAR(500),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (patient_id) REFERENCES patients(id)
);

-- Index for fast trend queries
CREATE INDEX IF NOT EXISTS idx_scores_patient_date ON scores(patient_id, scored_at);
CREATE INDEX IF NOT EXISTS idx_alerts_patient ON alerts(patient_id);
CREATE INDEX IF NOT EXISTS idx_sessions_patient ON sessions(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
