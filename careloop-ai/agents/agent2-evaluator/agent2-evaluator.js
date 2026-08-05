/**
 * Agent 2 — Clinical/Behavioral Evaluator
 *
 * Real LLM-based scoring using Hunyuan-lite. Sends today's transcript + last 7 days
 * of scores to the model with a rubric-based prompt. Outputs structured JSON.
 *
 * Falls back to deterministic heuristic scoring if Hunyuan is unavailable
 * (e.g. CAM permissions not yet granted), so demos never break.
 */

import { v4 as uuidv4 } from 'uuid';
import { sqlite3, DB_PATH } from '../db-helper.js';
import { hunyuanChatJSON, hunyuanChat } from '../llm-helper.js';

const SQLite3 = sqlite3.verbose();

const SCORING_SYSTEM_PROMPT = `You are a clinical evaluator for an elderly care monitoring system. You score a daily check-in transcript against the patient's trailing history.

You always output a single JSON object with this exact schema:
{
  "sentiment": {
    "score": <float between -1.0 (very negative) and 1.0 (very positive)>,
    "rationale": "<one-sentence clinical observation>"
  },
  "memory": {
    "score": <float between 0.0 (severe impairment) and 1.0 (intact)>,
    "rationale": "<one-sentence observation about recall, contradictions, vagueness>"
  },
  "medication": {
    "confirmed": "yes" | "no" | "unclear",
    "rationale": "<one-sentence observation>"
  }
}

Scoring guidance:
- sentiment: -1 (distressed, hostile, confused, denying) ... 0 (flat/neutral) ... +1 (upbeat, engaged, detailed)
- memory: 1.0 = clear recall of routines and specific details; 0.5 = some vague answers; 0.0 = denies established routines or denies medication history outright
- medication: "yes" only if they explicitly confirmed; "no" only if they explicitly denied; otherwise "unclear"
- Be conservative — when in doubt, prefer "unclear" over a definitive yes/no.
- Compare against the trailing week's scores: a single bad day is noise; a multi-day decline is signal.

Output ONLY the JSON object. No markdown fences, no commentary.`;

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
 * Score a transcript against patient history.
 * @param {string} sessionId
 * @param {string} patientId
 */
export async function evaluateSession(sessionId, patientId) {
  const db = new SQLite3.Database(DB_PATH, sqlite3.OPEN_READWRITE);

  try {
    const session = await dbGet(db, 'SELECT transcript_text FROM sessions WHERE id = ?', [sessionId]);
    if (!session) throw new Error('Session not found');

    const history = await dbAll(
      db,
      `SELECT scored_at, sentiment_score, memory_score, medication_confirmed, sentiment_rationale, memory_rationale, medication_rationale
       FROM scores WHERE patient_id = ? ORDER BY scored_at DESC LIMIT 7`,
      [patientId]
    );

    let score;
    let source;

    // Try real LLM scoring first
    try {
      score = await scoreWithLLM(session.transcript_text, history);
      source = 'hunyuan-lite';
    } catch (err) {
      console.warn(`[AGENT 2] Hunyuan unavailable (${err.message.slice(0, 80)}); falling back to heuristic`);
      score = heuristicScore(session.transcript_text, history);
      source = 'heuristic-fallback';
    }

    const scoreId = uuidv4();
    const today = new Date().toISOString().split('T')[0];
    const rationaleJson = JSON.stringify({
      ...score,
      _meta: { source, model: source === 'hunyuan-lite' ? 'hunyuan-lite' : 'deterministic-heuristic' }
    });

    await dbRun(
      db,
      `INSERT INTO scores (id, session_id, patient_id, scored_at, sentiment_score, sentiment_rationale,
         memory_score, memory_rationale, medication_confirmed, medication_rationale, raw_rationale_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scoreId, sessionId, patientId, today,
       score.sentiment.score, score.sentiment.rationale,
       score.memory.score, score.memory.rationale,
       score.medication.confirmed, score.medication.rationale,
       rationaleJson]
    );

    return {
      score_id: scoreId,
      session_id: sessionId,
      patient_id: patientId,
      scored_at: today,
      sentiment_score: score.sentiment.score,
      sentiment_rationale: score.sentiment.rationale,
      memory_score: score.memory.score,
      memory_rationale: score.memory.rationale,
      medication_confirmed: score.medication.confirmed,
      medication_rationale: score.medication.rationale,
      scoring_source: source
    };

  } finally {
    db.close();
  }
}

/**
 * LLM-based scoring via Hunyuan-lite.
 */
async function scoreWithLLM(transcript, history) {
  const historyText = history.length === 0
    ? '(No prior history available.)'
    : history.map(h =>
        `  ${h.scored_at}: sentiment=${h.sentiment_score?.toFixed(2)}, memory=${h.memory_score?.toFixed(2)}, med=${h.medication_confirmed}`
      ).join('\n');

  const userPrompt = `Trailing week of scores for this patient:
${historyText}

Today's check-in transcript:
---
${transcript}
---

Score today's transcript according to the rubric. Output only the JSON object.`;

  return await hunyuanChatJSON({
    model: 'hunyuan-lite',
    messages: [
      { Role: 'system', Content: SCORING_SYSTEM_PROMPT },
      { Role: 'user', Content: userPrompt }
    ],
    temperature: 0.3  // low temperature for consistent scoring
  });
}

/**
 * Deterministic heuristic fallback — keyword counting. Used when Hunyuan is unavailable
 * so the demo pipeline never breaks.
 */
function heuristicScore(transcript, history) {
  const t = transcript.toLowerCase();
  const posWords = ['good','great','wonderful','lovely','excellent','happy','well','fine','okay','yes'];
  const negWords = ['bad','terrible','sad','tired','lost','confused','never','forgot','don\'t','no'];

  const posCount = posWords.filter(w => t.includes(w)).length;
  const negCount = negWords.filter(w => t.includes(w)).length;
  const sentimentScore = posCount + negCount > 0
    ? Math.max(-1, Math.min(1, (posCount - negCount) / (posCount + negCount + 2)))
    : 0.1;

  let sentimentRationale;
  if (sentimentScore > 0.4) sentimentRationale = 'Upbeat, positive language, engaged responses.';
  else if (sentimentScore > 0) sentimentRationale = 'Mildly positive or neutral tone.';
  else if (sentimentScore > -0.4) sentimentRationale = 'Low energy, vague responses, some concern signals.';
  else sentimentRationale = 'Negative tone, confusion, denial, or hostility detected.';

  const vagueSignals = ["i don't remember","i dont remember","i don't know","i dont know","maybe","i think","not sure","forgot"];
  const contradictionSignals = ["never","i don't go","i dont go","not right","someone else","i'm not sick"];
  const avgPrevMemory = history.length > 0 ? history.reduce((s,h) => s+h.memory_score, 0)/history.length : 0.8;

  let memoryScore = avgPrevMemory;
  memoryScore -= vagueSignals.filter(w => t.includes(w)).length * 0.15;
  memoryScore -= contradictionSignals.filter(w => t.includes(w)).length * 0.25;
  const specifics = ['garden','macpherson','toast','egg','kopi','pills','medication','donepezil','walked','breakfast'];
  memoryScore += specifics.filter(w => t.includes(w)).length * 0.05;
  memoryScore = Math.max(0, Math.min(1, memoryScore));

  let memoryRationale;
  if (memoryScore > 0.8) memoryRationale = 'Clear recall of routines, specific details, no contradictions.';
  else if (memoryScore > 0.5) memoryRationale = 'Some vague moments but generally consistent with baseline.';
  else if (memoryScore > 0.3) memoryRationale = 'Significant vagueness or contradictions. Memory decline from baseline.';
  else memoryRationale = 'Severe memory impairment. Denies established routines.';

  const hasYes = ['yes','i took','took them','took both'].some(w => t.includes(w));
  const hasNo = ['no',"i don't take","i dont take","not sick","what medication"].some(w => t.includes(w));
  const hasUnclear = ["i think","maybe","i don't know","i'm not sure"].some(w => t.includes(w));

  let medication, medicationRationale;
  if (hasNo && !hasYes) { medication = 'no'; medicationRationale = 'Explicitly denied taking medication.'; }
  else if (hasYes && !hasNo) { medication = 'yes'; medicationRationale = 'Explicitly confirmed taking medication.'; }
  else if (hasUnclear) { medication = 'unclear'; medicationRationale = 'Hesitant or uncertain response regarding medication.'; }
  else { medication = 'unclear'; medicationRationale = 'No clear medication confirmation found in transcript.'; }

  return {
    sentiment: { score: sentimentScore, rationale: sentimentRationale },
    memory: { score: memoryScore, rationale: memoryRationale },
    medication: { confirmed: medication, rationale: medicationRationale }
  };
}

// CLI usage: node agent2-evaluator.js <session_id> <patient_id>
if (process.argv[2] && process.argv[3]) {
  evaluateSession(process.argv[2], process.argv[3])
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(err => { console.error('Error:', err.message); process.exit(1); });
}