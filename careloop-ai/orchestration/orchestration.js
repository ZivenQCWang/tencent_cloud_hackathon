/**
 * Orchestration Layer — Event-Driven Agent Handoff
 * 
 * Chains Agent 1 → Agent 2 → Agent 3 in sequence:
 *   1. Agent 1 runs check-in, stores transcript, returns session_id
 *   2. Agent 2 evaluates transcript, stores scores
 *   3. Agent 3 coordinates care: alerts, appointments, notifications
 * 
 * This is the core orchestration that demonstrates multi-agent collaboration.
 * In production: ADP workflow or SCF triggers.
 * In prototype: Sequential async function calls.
 */

import { runCheckin } from '../agents/agent1-companion/agent1-companion.js';
import { evaluateSession } from '../agents/agent2-evaluator/agent2-evaluator.js';
import { coordinateCare } from '../agents/agent3-coordinator/agent3-coordinator.js';
import { sqlite3, DB_PATH } from '../agents/db-helper.js';

const SQLite3 = sqlite3.verbose();

/**
 * Run the full CareLoop pipeline for a patient.
 * @param {string} patientId - Patient ID
 */
export async function runCareLoop(patientId) {
  console.log(`\n========== CARELOOP PIPELINE ==========`);
  console.log(`[ORCH] Starting pipeline for patient: ${patientId}`);
  console.log(`=======================================\n`);
  
  try {
    // === STEP 1: Agent 1 — Check-in ===
    console.log(`[ORCH] → Triggering Agent 1: Patient Memory Companion`);
    const session = await runCheckin(patientId);
    console.log(`[ORCH] ✓ Agent 1 complete. Session: ${session.session_id}`);
    console.log(`[ORCH]   Transcript length: ${session.transcript.length} chars`);
    
    // === STEP 2: Agent 2 — Evaluation ===
    console.log(`\n[ORCH] → Triggering Agent 2: Clinical/Behavioral Evaluator`);
    console.log(`[ORCH]   Analyzing transcript against 7-day history...`);
    const score = await evaluateSession(session.session_id, patientId);
    console.log(`[ORCH] ✓ Agent 2 complete. Score: ${score.score_id}`);
    console.log(`[ORCH]   Mood: ${score.sentiment_score.toFixed(2)} | Memory: ${score.memory_score.toFixed(2)} | Meds: ${score.medication_confirmed}`);
    
    // === STEP 3: Agent 3 — Care Coordination ===
    console.log(`\n[ORCH] → Triggering Agent 3: Caregiver Coordinator`);
    console.log(`[ORCH]   Generating summary, alerts, appointments...`);
    const actions = await coordinateCare(patientId, score.score_id);
    console.log(`[ORCH] ✓ Agent 3 complete.`);
    console.log(`[ORCH]   Alerts created: ${actions.alerts_created.length}`);
    console.log(`[ORCH]   Appointment scheduled: ${actions.appointment_scheduled ? 'YES' : 'NO'}`);
    console.log(`[ORCH]   Notifications: ${actions.notifications_sent.length}`);
    
    console.log(`\n========== PIPELINE COMPLETE ==========`);
    
    return {
      success: true,
      session_id: session.session_id,
      score_id: score.score_id,
      sentiment_score: score.sentiment_score,
      memory_score: score.memory_score,
      medication_confirmed: score.medication_confirmed,
      alerts_created: actions.alerts_created,
      appointment_scheduled: actions.appointment_scheduled,
      notifications: actions.notifications_sent
    };
    
  } catch (err) {
    console.error(`\n[ORCH] ✗ PIPELINE FAILED: ${err.message}`);
    console.error(err.stack);
    return { success: false, error: err.message };
  }
}

/**
 * Run the pipeline for all patients (daily cron job).
 */
export async function runDailyCheckins() {
  const db = new SQLite3.Database(DB_PATH, sqlite3.OPEN_READONLY);
  
  return new Promise((resolve, reject) => {
    db.all('SELECT id FROM patients', [], async (err, patients) => {
      db.close();
      if (err) return reject(err);
      
      const results = [];
      for (const patient of patients) {
        const result = await runCareLoop(patient.id);
        results.push(result);
      }
      
      resolve(results);
    });
  });
}

// CLI usage: node orchestration.js <patient_id>
if (process.argv[2]) {
  runCareLoop(process.argv[2])
    .then(result => {
      console.log('\n--- Final Result ---');
      console.log(JSON.stringify(result, null, 2));
    })
    .catch(err => {
      console.error('Fatal error:', err);
      process.exit(1);
    });
} else {
  console.log('Usage: node orchestration.js <patient_id>');
  console.log('Or import { runCareLoop, runDailyCheckins } from "./orchestration.js"');
}
