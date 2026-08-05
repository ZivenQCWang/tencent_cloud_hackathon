/**
 * Agent 3 — Caregiver Coordinator (Action Agent)
 *
 * Real LLM-generated caregiver summary via Hunyuan-turbo. Aggregates scored data
 * and produces:
 *   - Caregiver summary (Hunyuan-generated prose, not template strings)
 *   - Alerts (medication miss, cognitive decline, mood drop)
 *   - Auto-appointment scheduling when thresholds crossed
 *   - Notification dispatch (Slack/Discord/Telegram mock)
 *
 * Falls back to template-generated summary if Hunyuan is unavailable,
 * so the demo pipeline never breaks.
 *
 * Triggered after Agent 2 finishes scoring.
 */

import { v4 as uuidv4 } from 'uuid';
import { sqlite3, DB_PATH } from '../db-helper.js';
import { hunyuanChat } from '../llm-helper.js';

const SQLite3 = sqlite3.verbose();

const THRESHOLDS = {
  memory_decline_drop: 0.3,
  sentiment_negative_streak: 2,
  med_miss_in_last_n: 2,
  auto_appointment_drop: 0.4
};

const SUMMARY_SYSTEM_PROMPT = `You are a care coordinator drafting a brief, plain-English daily summary for a family caregiver of an elderly patient.

Rules:
- 3 to 5 sentences total. No more.
- Cite specific numbers (today vs. yesterday, week-over-week change).
- Do not diagnose. Do not say "dementia" or "Alzheimer's". Use neutral language like "memory changes" or "concerning pattern".
- End with one clear action the caregiver should take today, or "No action needed today" if all scores are stable.
- Output plain text, no markdown, no JSON, no bullet points.`;

function dbRun(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) { if (err) return reject(err); resolve(this); });
  });
}
function dbGet(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => { if (err) return reject(err); resolve(row); });
  });
}
function dbAll(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => { if (err) return reject(err); resolve(rows); });
  });
}

/**
 * Run Agent 3 for a patient after a new score is available.
 */
export async function coordinateCare(patientId, scoreId) {
  const db = new SQLite3.Database(DB_PATH, sqlite3.OPEN_READWRITE);

  try {
    const scores = await dbAll(
      db,
      `SELECT * FROM scores WHERE patient_id = ? ORDER BY scored_at DESC LIMIT 7`,
      [patientId]
    );

    if (scores.length === 0) return { message: 'No scores found for patient' };

    const latest = scores[0];
    const previous = scores.length > 1 ? scores[1] : null;
    const oldest = scores[scores.length - 1];

    const patient = await dbGet(
      db,
      `SELECT p.*, c.name as caregiver_name, c.contact_method, c.contact_value
       FROM patients p
       JOIN caregivers c ON p.caregiver_id = c.id
       WHERE p.id = ?`,
      [patientId]
    );

    const actions = {
      summary: null,
      alerts_created: [],
      appointment_scheduled: null,
      notifications_sent: []
    };

    // --- Alert: Cognitive decline ---
    if (scores.length >= 2) {
      const memDrop = oldest.memory_score - latest.memory_score;
      if (memDrop >= THRESHOLDS.memory_decline_drop) {
        const alertId = uuidv4();
        await dbRun(
          db,
          `INSERT INTO alerts (id, patient_id, type, detail, severity)
           VALUES (?, ?, ?, ?, ?)`,
          [alertId, patientId, 'cognitive_decline',
           `Memory score dropped from ${oldest.memory_score.toFixed(2)} to ${latest.memory_score.toFixed(2)} over ${scores.length} days. ${latest.memory_rationale}`,
           'high']
        );
        actions.alerts_created.push({ id: alertId, type: 'cognitive_decline', severity: 'high' });
      }
    }

    // --- Alert: Medication miss ---
    const recentMed = scores.slice(0, 3);
    const medMisses = recentMed.filter(s => s.medication_confirmed !== 'yes').length;
    if (medMisses >= THRESHOLDS.med_miss_in_last_n) {
      const alertId = uuidv4();
      await dbRun(
        db,
        `INSERT INTO alerts (id, patient_id, type, detail, severity)
         VALUES (?, ?, ?, ?, ?)`,
        [alertId, patientId, 'med_miss',
         `Medication compliance failed in ${medMisses} of last 3 days. Latest: ${latest.medication_confirmed} - ${latest.medication_rationale}`,
         'critical']
      );
      actions.alerts_created.push({ id: alertId, type: 'med_miss', severity: 'critical' });
    }

    // --- Alert: Mood drop ---
    const negativeDays = scores.filter(s => s.sentiment_score < 0).length;
    if (negativeDays >= THRESHOLDS.sentiment_negative_streak) {
      const alertId = uuidv4();
      await dbRun(
        db,
        `INSERT INTO alerts (id, patient_id, type, detail, severity)
         VALUES (?, ?, ?, ?, ?)`,
        [alertId, patientId, 'mood_drop',
         `Sentiment negative for ${negativeDays} of last ${scores.length} days. Latest: ${latest.sentiment_score.toFixed(2)} - ${latest.sentiment_rationale}`,
         'high']
      );
      actions.alerts_created.push({ id: alertId, type: 'mood_drop', severity: 'high' });
    }

    // --- Auto-appointment scheduling ---
    const totalMemDrop = oldest.memory_score - latest.memory_score;
    if (totalMemDrop >= THRESHOLDS.auto_appointment_drop) {
      const existing = await dbGet(
        db,
        `SELECT id FROM appointments WHERE patient_id = ? AND status = 'scheduled' AND scheduled_at > datetime('now')`,
        [patientId]
      );
      if (!existing) {
        const apptId = uuidv4();
        const scheduledAt = new Date();
        scheduledAt.setDate(scheduledAt.getDate() + 2);
        await dbRun(
          db,
          `INSERT INTO appointments (id, patient_id, scheduled_at, status, source, reason)
           VALUES (?, ?, ?, 'scheduled', 'auto', ?)`,
          [apptId, patientId, scheduledAt.toISOString(),
           `Auto-scheduled: Memory score declined ${totalMemDrop.toFixed(2)} points over ${scores.length} days. Medication: ${latest.medication_confirmed}. Mood: ${latest.sentiment_score.toFixed(2)}. Recommend cognitive assessment.`]
        );
        actions.appointment_scheduled = { id: apptId, scheduled_at: scheduledAt.toISOString() };
      }
    }

    // --- LLM-generated caregiver summary ---
    try {
      actions.summary = await generateSummary(patient, scores, latest, previous);
    } catch (err) {
      console.warn(`[AGENT 3] Hunyuan unavailable (${err.message.slice(0, 80)}); using fallback summary`);
      actions.summary = fallbackSummary(patient, scores, latest, previous);
    }

    // --- Notification dispatch (mock) ---
    const notification = {
      channel: patient.contact_method || 'slack',
      recipient: patient.contact_value || '#careloop-alerts',
      message: formatNotification(patient, actions.summary, actions.alerts_created, actions.appointment_scheduled)
    };
    actions.notifications_sent.push(notification);

    console.log(`[AGENT 3] Notification to ${notification.channel} (${notification.recipient}):`);
    console.log(notification.message);

    return actions;

  } finally {
    db.close();
  }
}

/**
 * LLM-generated caregiver summary.
 */
async function generateSummary(patient, scores, latest, previous) {
  const trend = scores.map(s => s.scored_at).reverse();
  const sent = scores.map(s => s.sentiment_score).reverse();
  const mem = scores.map(s => s.memory_score).reverse();
  const med = scores.map(s => s.medication_confirmed).reverse();

  const userPrompt = `Patient: ${patient.name}.
Today's scores (${latest.scored_at}): sentiment=${latest.sentiment_score.toFixed(2)}, memory=${latest.memory_score.toFixed(2)}, medication=${latest.medication_confirmed}.
Yesterday (${previous?.scored_at || 'n/a'}): sentiment=${previous?.sentiment_score?.toFixed(2) || 'n/a'}, memory=${previous?.memory_score?.toFixed(2) || 'n/a'}, medication=${previous?.medication_confirmed || 'n/a'}.
7-day trend (oldest -> newest):
  dates: ${trend.join(', ')}
  sentiment: ${sent.map(s => s.toFixed(2)).join(', ')}
  memory: ${mem.map(m => m.toFixed(2)).join(', ')}
  medication: ${med.join(', ')}

Rationale from the evaluator:
  Sentiment: ${latest.sentiment_rationale}
  Memory: ${latest.memory_rationale}
  Medication: ${latest.medication_rationale}

Write the caregiver summary.`;

  return (await hunyuanChat({
    model: 'hunyuan-turbo',
    messages: [
      { Role: 'system', Content: SUMMARY_SYSTEM_PROMPT },
      { Role: 'user', Content: userPrompt }
    ],
    temperature: 0.5
  })).trim();
}

/**
 * Template-based fallback summary (used when Hunyuan unavailable).
 */
function fallbackSummary(patient, scores, latest, previous) {
  const avgSent = scores.reduce((s,x) => s + x.sentiment_score, 0) / scores.length;
  const avgMem = scores.reduce((s,x) => s + x.memory_score, 0) / scores.length;

  let s = `CareLoop daily summary for ${patient.name} (${new Date().toLocaleDateString()}). `;
  s += `Mood today is ${latest.sentiment_score > 0 ? 'positive' : latest.sentiment_score > -0.3 ? 'neutral' : 'negative'} (${latest.sentiment_score.toFixed(2)}`;
  if (previous) s += `, was ${previous.sentiment_score.toFixed(2)} yesterday`;
  s += `). Memory score is ${latest.memory_score.toFixed(2)}`;
  if (previous) s += ` (was ${previous.memory_score.toFixed(2)} yesterday)`;
  s += `. Medication confirmation: ${latest.medication_confirmed}. `;
  s += `Week averages: mood ${avgSent.toFixed(2)}, memory ${avgMem.toFixed(2)}. `;
  if (latest.memory_score < 0.4 || latest.sentiment_score < -0.3 || latest.medication_confirmed !== 'yes') {
    s += `Action needed — multiple warning signals detected. Please review the dashboard.`;
  } else {
    s += `No action needed today.`;
  }
  return s;
}

function formatNotification(patient, summary, alerts, appt) {
  let msg = `**CareLoop Alert — ${patient.name}**\n\n${summary}\n\n`;
  if (alerts.length > 0) {
    msg += `**Active Alerts (${alerts.length}):**\n`;
    alerts.forEach(a => { msg += `- [${a.severity.toUpperCase()}] ${a.type.replace(/_/g,' ')}\n`; });
  }
  if (appt) {
    msg += `\n**Appointment auto-scheduled:** ${new Date(appt.scheduled_at).toLocaleString()}\n`;
  }
  msg += `\nDashboard: https://careloop.edgeone.app/dashboard`;
  return msg;
}

// CLI usage: node agent3-coordinator.js <patient_id> <score_id>
if (process.argv[2] && process.argv[3]) {
  coordinateCare(process.argv[2], process.argv[3])
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(err => { console.error('Error:', err.message); process.exit(1); });
}