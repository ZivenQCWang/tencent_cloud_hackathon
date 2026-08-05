import express from 'express';
import cors from 'cors';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { verbose } = sqlite3;
const SQLite3 = verbose();

const app = express();
app.use(cors());
app.use(express.json());

const DB_PATH = path.join(__dirname, '../database/careloop.db');
const DASHBOARD_PATH = path.join(__dirname, '../dashboard/index.html');

function getDB() {
  return new SQLite3.Database(DB_PATH, SQLite3.OPEN_READONLY);
}

// Serve dashboard at / and /dashboard
app.get('/', (req, res) => {
  res.sendFile(DASHBOARD_PATH);
});
app.get('/dashboard', (req, res) => {
  res.sendFile(DASHBOARD_PATH);
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'careloop-api' });
});

// Get all patients with caregiver info
app.get('/api/patients', (req, res) => {
  const db = getDB();
  db.all(`
    SELECT p.*, c.name as caregiver_name, c.contact_method, c.contact_value
    FROM patients p
    JOIN caregivers c ON p.caregiver_id = c.id
  `, [], (err, rows) => {
    db.close();
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// Get patient by ID with full context
app.get('/api/patients/:id', (req, res) => {
  const db = getDB();
  const patientId = req.params.id;
  
  db.get(`
    SELECT p.*, c.name as caregiver_name, c.contact_method, c.contact_value
    FROM patients p
    JOIN caregivers c ON p.caregiver_id = c.id
    WHERE p.id = ?
  `, [patientId], (err, patient) => {
    if (err) {
      db.close();
      return res.status(500).json({ error: err.message });
    }
    if (!patient) {
      db.close();
      return res.status(404).json({ error: 'Patient not found' });
    }

    // Get last 7 days of scores
    db.all(`
      SELECT scored_at, sentiment_score, memory_score, medication_confirmed,
             sentiment_rationale, memory_rationale, medication_rationale
      FROM scores
      WHERE patient_id = ?
      ORDER BY scored_at DESC
      LIMIT 7
    `, [patientId], (err, scores) => {
      if (err) {
        db.close();
        return res.status(500).json({ error: err.message });
      }

      // Get active alerts
      db.all(`
        SELECT id, triggered_at, type, detail, severity, resolved
        FROM alerts
        WHERE patient_id = ? AND resolved = FALSE
        ORDER BY triggered_at DESC
      `, [patientId], (err, alerts) => {
        if (err) {
          db.close();
          return res.status(500).json({ error: err.message });
        }

        // Get next appointment
        db.get(`
          SELECT id, scheduled_at, status, source, reason
          FROM appointments
          WHERE patient_id = ? AND status = 'scheduled'
          ORDER BY scheduled_at ASC
          LIMIT 1
        `, [patientId], (err, appointment) => {
          db.close();
          if (err) return res.status(500).json({ error: err.message });

          res.json({
            patient,
            scores: scores.reverse(), // Chronological order
            alerts,
            appointment: appointment || null
          });
        });
      });
    });
  });
});

// Get recent sessions for a patient
app.get('/api/patients/:id/sessions', (req, res) => {
  const db = getDB();
  db.all(`
    SELECT id, started_at, status, transcript_text
    FROM sessions
    WHERE patient_id = ?
    ORDER BY started_at DESC
    LIMIT 10
  `, [req.params.id], (err, rows) => {
    db.close();
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// Mark alert as resolved
app.post('/api/alerts/:id/resolve', (req, res) => {
  const db = new SQLite3.Database(DB_PATH);
  const resolvedBy = req.body.resolved_by || 'caregiver';
  
  db.run(`
    UPDATE alerts
    SET resolved = TRUE, resolved_at = CURRENT_TIMESTAMP, resolved_by = ?
    WHERE id = ?
  `, [resolvedBy, req.params.id], function(err) {
    db.close();
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: 'Alert not found' });
    res.json({ success: true, message: 'Alert resolved' });
  });
});

// Cancel an appointment (manual override)
app.post('/api/appointments/:id/cancel', (req, res) => {
  const db = new SQLite3.Database(DB_PATH);
  const reason = req.body.reason || 'Cancelled by caregiver';
  
  db.run(`
    UPDATE appointments
    SET status = 'cancelled', reason = ?
    WHERE id = ?
  `, [reason, req.params.id], function(err) {
    db.close();
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: 'Appointment not found' });
    res.json({ success: true, message: 'Appointment cancelled' });
  });
});

// Schedule a new appointment (manual override)
app.post('/api/patients/:id/appointments', (req, res) => {
  const db = new SQLite3.Database(DB_PATH);
  const { scheduled_at, reason } = req.body;
  const apptId = uuidv4();
  
  db.run(`
    INSERT INTO appointments (id, patient_id, scheduled_at, status, source, reason)
    VALUES (?, ?, ?, 'scheduled', 'manual', ?)
  `, [apptId, req.params.id, scheduled_at, reason || 'Manual scheduling'], function(err) {
    db.close();
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true, appointment_id: apptId });
  });
});

// Trigger Agent 1 (demo endpoint)
app.post('/api/trigger-checkin', async (req, res) => {
  const { patient_id } = req.body;
  if (!patient_id) return res.status(400).json({ error: 'patient_id required' });
  
  // In a real deployment, this would trigger the agent via ADP/SCF
  // For demo: queue it and return immediately
  res.json({ 
    success: true, 
    message: 'Check-in triggered',
    patient_id,
    session_id: uuidv4(),
    status: 'queued'
  });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`[CareLoop] API running on http://localhost:${PORT}`);
  console.log(`         Health: http://localhost:${PORT}/api/health`);
});

export default app;
