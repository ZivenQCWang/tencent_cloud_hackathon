/**
 * Tencent Cloud helper — Hunyuan LLM + ASR + TTS.
 *
 * All three via official `tencentcloud-sdk-nodejs`.
 *
 * Set credentials via env vars:
 *   TENCENT_SECRET_ID, TENCENT_SECRET_KEY
 *
 * Required CAM/service activation:
 *   - Hunyuan: console.tencentcloud.com/hunyuan → activate
 *   - ASR:     console.tencentcloud.com/asr → activate
 *   - TTS:     console.tencentcloud.com/tts → activate
 *
 * Root-account keys inherit permissions automatically once services are activated.
 */

import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const tencentcloud = require('tencentcloud-sdk-nodejs');

function getCreds() {
  const secretId = process.env.TENCENT_SECRET_ID;
  const secretKey = process.env.TENCENT_SECRET_KEY;
  if (!secretId || !secretKey) {
    throw new Error(
      'Tencent credentials missing. Set TENCENT_SECRET_ID and TENCENT_SECRET_KEY env vars.'
    );
  }
  return { secretId, secretKey };
}

// ============================================================
// HUNYUAN LLM
// ============================================================

const HunyuanClient = tencentcloud.hunyuan.v20230901.Client;

/**
 * Call Hunyuan ChatCompletions.
 */
export async function hunyuanChat({ model, messages, temperature = 0.7 }) {
  const client = new HunyuanClient({
    credential: getCreds(),
    region: process.env.TENCENT_REGION || 'ap-guangzhou'
  });
  const res = await client.ChatCompletions({ Model: model, Messages: messages, Temperature: temperature });
  return res.Choices?.[0]?.Message?.Content || '';
}

/**
 * Chat that returns parsed JSON (strips ```json fences if present).
 */
export async function hunyuanChatJSON(opts) {
  const content = await hunyuanChat(opts);
  let cleaned = content.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  }
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    throw new Error(`Failed to parse Hunyuan JSON: ${cleaned.slice(0, 200)}`);
  }
}

// ============================================================
// ASR — Automatic Speech Recognition (speech → text)
// ============================================================
// Use SentenceRecognition for short utterances (< 60s) — the typical
// turn-by-turn reply from a senior during a check-in. For longer audio,
// use CreateRecTask (async batch).
// https://cloud.tencent.com/document/api/1093/35646

const AsrClient = tencentcloud.asr.v20190614.Client;

/**
 * Transcribe a short audio clip (≤ 60s) to text.
 *
 * @param {object} opts
 * @param {Buffer|string} opts.audioBuffer - raw audio bytes (or base64 string)
 * @param {number} [opts.audioBytes] - byte length if passing base64 string
 * @param {string} [opts.engineModelType='16k_zh'] - 16k_zh | 16k_en | 16k_ca
 * @param {string} [opts.sourceType=1] - 1 = audio data
 * @param {string} [opts.voiceFormat='wav'] - wav | mp3 | m4a | pcm
 * @returns {Promise<string>} transcribed text
 */
export async function asrTranscribe({
  audioBuffer,
  audioBytes,
  engineModelType = '16k_zh',
  sourceType = 1,
  voiceFormat = 'wav'
}) {
  const client = new AsrClient({
    credential: getCreds(),
    region: process.env.TENCENT_REGION || 'ap-guangzhou'
  });

  // SDK expects UsrAudioData as base64 string
  let base64Data;
  if (typeof audioBuffer === 'string') {
    base64Data = audioBuffer;
  } else {
    base64Data = audioBuffer.toString('base64');
  }

  const params = {
    UsrAudioData: base64Data,
    SourceType: sourceType,
    VoiceFormat: voiceFormat,
    UsrAudioMeta: { AudioBytes: audioBytes || (typeof audioBuffer === 'string' ? audioBuffer.length : audioBuffer.length) },
    DataLen: audioBytes || (typeof audioBuffer === 'string' ? audioBuffer.length : audioBuffer.length),
    EngineModelType: engineModelType
  };

  const res = await client.SentenceRecognition(params);
  return res.Result || '';
}

// ============================================================
// TTS — Text-to-Speech (text → audio bytes)
// ============================================================
// https://cloud.tencent.com/document/api/1073/37991

const TtsClient = tencentcloud.tts.v20190823.Client;

/**
 * Synthesize speech from text.
 *
 * @param {object} opts
 * @param {string} opts.text - input text (≤ 150 chars per call)
 * @param {string} [opts.voiceType='zh-HK-Tracy'] - speaker voice
 *   Common warm voices for elderly care:
 *     zh-HK-Tracy     (HK female, warm)
 *     zh-HK-Samantha  (HK female, gentle)
 *     zh-CN-Xiaoxiao  (CN female, friendly)
 *     zh-CN-Yunxi     (CN male, calm)
 * @param {string} [opts.codec='mp3'] - wav | mp3 | pcm
 * @param {number} [opts.sampleRate=16000]
 * @param {number} [opts.speed=0] - speaking rate, -2 (slowest) ... +2 (fastest). Default 0 = normal. Use -1 or -2 for elderly pace.
 * @returns {Promise<Buffer>} raw audio bytes
 */
export async function ttsSynthesize({
  text,
  voiceType = 'zh-HK-Tracy',
  codec = 'mp3',
  sampleRate = 16000,
  speed = -1   // slightly slower for senior audience
}) {
  const client = new TtsClient({
    credential: getCreds(),
    region: process.env.TENCENT_REGION || 'ap-guangzhou'
  });

  const params = {
    Text: text,
    VoiceType: voiceType,
    Codec: codec,
    SampleRate: sampleRate,
    Speed: speed
  };

  const res = await client.TextToVoice(params);
  if (!res.Audio) {
    throw new Error('TTS returned no audio');
  }
  return Buffer.from(res.Audio, 'base64');
}