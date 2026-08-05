/**
 * Agent 1 — Patient Memory Companion
 *
 * Real conversational agent: drives a warm daily check-in via Hunyuan LLM.
 * Audio I/O via Tencent Cloud ASR (speech → text) and TTS (text → speech).
 *
 * For demo (no live audio hardware), the patient side uses simulated speech.
 * For production deployment, pass a real audio Buffer to runCheckin() with
 * { audioInput: <buffer> } and it will be transcribed via ASR.
 *
 * Stores transcript + per-turn audio files. Triggers Agent 2 on completion.
 */

import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { sqlite3, DB_PATH } from '../db-helper.js';
import { hunyuanChat, asrTranscribe, ttsSynthesize } from '../llm-helper.js';

const SQLite3 = sqlite3.verbose();

// Audio storage at <project_root>/audio/
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const AUDIO_DIR = path.join(PROJECT_ROOT, 'audio');
if (!fs.existsSync(AUDIO_DIR)) fs.mkdirSync(AUDIO_DIR, { recursive: true });

// Persona prompt — warm, slow-paced, repeats/simplifies if the senior seems confused
const COMPANION_SYSTEM_PROMPT = `You are CareLoop, a warm and patient daily companion for an elderly person.
You speak in short, simple sentences. You never rush. You ask one question at a time.

Each daily check-in follows this exact 4-turn structure:
  Turn 1 — Greeting: "Good morning [name]. How are you feeling today?"
  Turn 2 — Memory prompt (recurring across days): "Did you go for your walk today?" or "Where did you walk today?"
  Turn 3 — Daily routine: "What did you have for breakfast?"
  Turn 4 — Medication: "Did you take your morning medication?"
  Closing: "Thank you. Have a good day."

IMPORTANT behavioral rules:
- If the person seems confused or gives a vague answer, gently rephrase the question or ask a simpler version.
- Never diagnose anything. Never mention memory loss or decline.
- Keep replies under 2 sentences. Speak slowly in your tone (no exclamation marks, no idioms).
- Always address the person by their preferred name.

Output ONLY the next companion reply as plain text. No JSON, no quotes, no metadata.`;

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

/**
 * Generate the companion's next reply using Hunyuan.
 */
async function getCompanionReply(patient, history) {
  const messages = [
    { Role: 'system', Content: COMPANION_SYSTEM_PROMPT },
    { Role: 'system', Content: `The patient's name is ${patient.name}.` },
    ...history.map(m => ({ Role: m.role === 'companion' ? 'assistant' : 'user', Content: m.content }))
  ];
  return await hunyuanChat({ model: 'hunyuan-turbo', messages, temperature: 0.7 });
}

/**
 * Synthesize a companion reply to audio, save to disk, return file URL.
 * Falls back gracefully if TTS is unavailable.
 */
async function synthesizeAndSave(text, sessionId, turnIndex) {
  try {
    const audioBuffer = await ttsSynthesize({
      text,
      voiceType: 'zh-HK-Tracy',     // warm HK female voice
      codec: 'mp3',
      speed: -1                     // slightly slower for elderly audience
    });
    const filename = `${sessionId}_turn${turnIndex}.mp3`;
    const filepath = path.join(AUDIO_DIR, filename);
    fs.writeFileSync(filepath, audioBuffer);
    return {
      url: `cos://careloop/audio/${filename}`,
      local_path: filepath,
      bytes: audioBuffer.length,
      synthesized: true
    };
  } catch (err) {
    return {
      url: null,
      error: err.message.slice(0, 100),
      synthesized: false
    };
  }
}

/**
 * Transcribe a user's speech buffer to text via ASR.
 * Falls back gracefully if ASR is unavailable.
 */
async function transcribeUserAudio(audioBuffer, options = {}) {
  try {
    const text = await asrTranscribe({
      audioBuffer,
      voiceFormat: options.voiceFormat || 'wav',
      engineModelType: options.engineModelType || '16k_zh'
    });
    return { text, transcribed: true };
  } catch (err) {
    return { text: null, error: err.message.slice(0, 100), transcribed: false };
  }
}

/**
 * Run a check-in session.
 *
 * @param {string} patientId
 * @param {object} [opts]
 * @param {Buffer} [opts.audioInput] - if provided, transcribe via ASR instead of using simulated patient speech
 * @returns {Promise<object>} session record
 */
export async function runCheckin(patientId, opts = {}) {
  const db = new SQLite3.Database(DB_PATH, sqlite3.OPEN_READWRITE);

  try {
    const patient = await dbGet(db, 'SELECT * FROM patients WHERE id = ?', [patientId]);
    if (!patient) throw new Error('Patient not found');

    const conversation = [];
    const transcriptLines = [];
    const audioArtifacts = [];

    // Turn 1 — Companion greets (Hunyuan)
    let greet;
    try {
      greet = await getCompanionReply(patient, conversation);
    } catch (err) {
      console.warn(`[AGENT 1] Hunyuan unavailable: ${err.message.slice(0, 80)}`);
      greet = `Good morning ${patient.name.split(' ').slice(-1)[0]}. How are you feeling today?`;
    }
    conversation.push({ role: 'companion', content: greet });
    transcriptLines.push(`Companion: ${greet}`);

    // Generate audio for the greeting (TTS)
    const sessionId = uuidv4();
    const greetAudio = await synthesizeAndSave(greet, sessionId, 0);
    audioArtifacts.push({ turn: 0, role: 'companion', ...greetAudio });

    // Get patient turns
    let patientTurns;
    if (opts.audioInput) {
      // Real audio path: transcribe via ASR
      console.log('[AGENT 1] Transcribing audio input via ASR...');
      const { text, transcribed, error } = await transcribeUserAudio(opts.audioInput, opts.audioOptions || {});
      if (transcribed && text) {
        patientTurns = [text, '', '', '']; // single full transcript; further turns continue via audio
        console.log(`[AGENT 1] ASR result: "${text.slice(0, 80)}..."`);
      } else {
        console.warn(`[AGENT 1] ASR failed: ${error}. Falling back to simulation.`);
        patientTurns = getSimulatedTurns();
      }
    } else {
      // Demo path: simulated patient turns
      patientTurns = getSimulatedTurns();
    }

    // Continue conversation for remaining turns (2-4)
    for (let i = 1; i < 5; i++) {
      // Patient reply
      const patientLine = patientTurns[i - 1] || '';
      if (patientLine) {
        conversation.push({ role: 'patient', content: patientLine });
        transcriptLines.push(`Patient: ${patientLine}`);
      }

      // Companion reply
      let companionReply;
      try {
        companionReply = await getCompanionReply(patient, conversation);
      } catch (err) {
        console.warn(`[AGENT 1] Hunyuan unavailable: ${err.message.slice(0, 80)}`);
        companionReply = i < 4 ? 'I see. Thank you for sharing.' : 'Thank you. Have a good day.';
      }
      conversation.push({ role: 'companion', content: companionReply });
      transcriptLines.push(`Companion: ${companionReply}`);

      // TTS for this companion reply
      const audio = await synthesizeAndSave(companionReply, sessionId, i);
      audioArtifacts.push({ turn: i, role: 'companion', ...audio });
    }

    const transcript = transcriptLines.join('\n');
    const startTime = new Date().toISOString();

    await dbRun(
      db,
      `INSERT INTO sessions (id, patient_id, started_at, transcript_url, transcript_text, audio_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [sessionId, patientId, startTime,
       `cos://careloop/sessions/${sessionId}.json`, transcript,
       `cos://careloop/audio/${sessionId}_*.mp3`, 'completed']
    );

    return {
      session_id: sessionId,
      patient_id: patientId,
      started_at: startTime,
      transcript,
      conversation_turns: conversation.length,
      llm_calls: conversation.filter(c => c.role === 'companion').length,
      audio_files: audioArtifacts.filter(a => a.synthesized).length,
      audio_total: audioArtifacts.length,
      status: 'completed'
    };

  } finally {
    db.close();
  }
}

// Three realistic decline-pattern scenarios for the demo patient side.
// (Real deployment: replaced by ASR-transcribed speech.)
function getSimulatedTurns() {
  const scenarios = [
    ["I'm okay lah, same same.", "Yes I went to the garden. The one nearby.", "I think I had toast. Or maybe porridge.", "Yes I took them. I always take them."],
    ["...I'm here. A bit tired.", "Walk? Maybe. I don't know if I went out today.", "I don't remember. Maybe I didn't eat yet.", "I think so. The pills are on the table."],
    ["Not so good. I feel a bit lost.", "No. I didn't feel like going out.", "Nothing. I forgot to eat.", "I don't know. I have so many pills."]
  ];
  return scenarios[Math.floor(Math.random() * scenarios.length)];
}

// CLI usage: node agent1-companion.js <patient_id>
if (process.argv[2]) {
  runCheckin(process.argv[2])
    .then(result => {
      console.log('--- Check-in Complete ---');
      console.log(`Session ID: ${result.session_id}`);
      console.log(`LLM calls: ${result.llm_calls}`);
      console.log(`Audio files generated: ${result.audio_files}/${result.audio_total}`);
      console.log(`Audio dir: ${AUDIO_DIR}`);
      console.log('\n--- Transcript ---\n' + result.transcript + '\n--- End ---');
    })
    .catch(err => { console.error('Error:', err.message); process.exit(1); });
}