#!/usr/bin/env node
/**
 * CareLoop AI - Demo Script
 * 
 * Runs the 3-minute demo flow:
 *   1. Show architecture
 *   2. Trigger today's check-in (Agent 1)
 *   3. Wait for Agent 2 scoring
 *   4. Wait for Agent 3 coordination
 *   5. Print summary of generated alerts/appointments
 *   6. Open dashboard link
 */

import { runCareLoop } from './orchestration.js';
import { sqlite3, DB_PATH } from '../agents/db-helper.js';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const SQLite3 = sqlite3.verbose();

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

async function getPatientId() {
  return new Promise((resolve, reject) => {
    const db = new SQLite3.Database(DB_PATH, sqlite3.OPEN_READONLY);
    db.get('SELECT id, name FROM patients LIMIT 1', [], (err, row) => {
      db.close();
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function printHeader(text) {
  console.log('\n' + '='.repeat(80));
  console.log('  ' + text);
  console.log('='.repeat(80) + '\n');
}

async function runDemo() {
  printHeader('CareLoop AI - Live Demo');
  console.log('Tencent Cloud "Age Well" AI Agent Track');
  console.log('Singapore Hackathon 2026');
  console.log('');
  console.log('Architecture: 3-agent chain (Companion -> Evaluator -> Coordinator)');
  console.log('Stack: WorkBuddy + CodeBuddy + Tencent Cloud (Hunyuan, ASR, TTS, SCF, COS, TDSQL-C, EdgeOne)');
  console.log('');

  // Step 1: Architecture
  printHeader('STEP 1 / 6 - Architecture');
  console.log('Three agents, event-driven handoff:');
  console.log('');
  console.log('  Agent 1 [Patient Memory Companion]');
  console.log('    -> Input: microphone (Tencent ASR)');
  console.log('    -> Brain: Hunyuan-turbo (warm, slow-paced dialogue)');
  console.log('    -> Output: spoken reply (Tencent TTS) + transcript to COS');
  console.log('    -> Trigger: session.completed -> Agent 2');
  console.log('');
  console.log('  Agent 2 [Clinical/Behavioral Evaluator]');
  console.log('    -> Input: transcript + last 7 days of scores from TDSQL-C');
  console.log('    -> Brain: Hunyuan-lite (rubric-based scoring, JSON output)');
  console.log('    -> Output: {sentiment, memory, medication} scores');
  console.log('    -> Trigger: score.persisted -> Agent 3');
  console.log('');
  console.log('  Agent 3 [Caregiver Coordinator]');
  console.log('    -> Input: today + trailing week scores');
  console.log('    -> Brain: Hunyuan-turbo (action policy + notification draft)');
  console.log('    -> Output: caregiver summary + alerts + auto-appointment');
  console.log('    -> Side effect: Slack/Discord/Telegram notification via WorkBuddy');
  console.log('');
  await delay(3000);

  // Step 2: Patient context
  printHeader('STEP 2 / 6 - Patient Context');
  const patient = await getPatientId();
  console.log(`Patient: ${patient.name} (${patient.id})`);
  console.log('Seeded: 7 days of declining cognitive/behavioral data');
  console.log('  Day 1: Mood +0.72, Memory 0.95, Meds confirmed');
  console.log('  Day 4: Mood +0.10, Memory 0.45, Meds unclear');
  console.log('  Day 7: Mood -0.45, Memory 0.20, Meds unclear');
  console.log('');
  await delay(2000);

  // Step 3-5: Run the pipeline
  printHeader('STEP 3-5 / 6 - Running Agent Chain (1 -> 2 -> 3)');
  console.log('Triggering daily check-in...\n');
  const result = await runCareLoop(patient.id);

  if (!result.success) {
    console.error('Pipeline failed:', result.error);
    process.exit(1);
  }

  console.log('\n');
  printHeader('STEP 6 / 6 - Caregiver Receives');
  console.log('Generated alerts:');
  console.log(`  - ${result.alerts_created.length} new alert(s) written to TDSQL-C`);
  console.log(`  - Appointment auto-scheduled: ${result.appointment_scheduled ? 'YES' : 'NO'}`);
  console.log(`  - Notification dispatched to: ${result.notifications[0]?.channel}`);
  console.log('');
  console.log('Next step: Open the caregiver dashboard:');
  console.log('  https://careloop.edgeone.app/dashboard');
  console.log('');
  console.log('Demo complete. Questions?');
}

runDemo().catch(err => {
  console.error('Demo failed:', err);
  process.exit(1);
});