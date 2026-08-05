#!/usr/bin/env python3
"""
CareLoop AI - Synthetic 7-Day Seed Script
Generates a realistic declining patient profile for demo purposes.
"""

import sqlite3
import json
import uuid
import os
from datetime import datetime, timedelta
import random

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "careloop.db")
SCHEMA_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "schema.sql")

def init_db():
    with open(SCHEMA_PATH, "r") as f:
        schema = f.read()
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(schema)
    conn.commit()
    conn.close()

def seed():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()

    # --- Caregiver ---
    caregiver_id = str(uuid.uuid4())
    c.execute(
        "INSERT INTO caregivers (id, name, contact_method, contact_value) VALUES (?, ?, ?, ?)",
        (caregiver_id, "Sarah Lim", "slack", "#careloop-alerts")
    )

    # --- Patient ---
    patient_id = str(uuid.uuid4())
    c.execute(
        "INSERT INTO patients (id, name, timezone, caregiver_id, baseline_notes) VALUES (?, ?, ?, ?, ?)",
        (patient_id, "Mdm. Tan Siew Hwa", "Asia/Singapore", caregiver_id,
         "Early-stage memory concerns. Lives alone in HDB flat. Walks at MacPherson Community Garden most mornings. Medications: Donepezil 5mg (morning), Amlodipine 5mg (morning).")
    )

    # --- 7 Days of Sessions (declining trend) ---
    base_date = datetime(2026, 8, 5, 9, 0, 0)  # Most recent day is Aug 5

    # Declining scenario design:
    # Day 1-2: Good mood, remembers walk, confirms meds
    # Day 3-4: Slightly vague, mood okay, confirms meds
    # Day 5: Vague about walk, mood slightly down, confirms meds
    # Day 6: Doesn't remember walk, mood low, medication unclear
    # Day 7: Contradicts previous answer, mood low, medication unclear

    transcripts = [
        # Day 1 (Jul 30) - Baseline good
        {
            "date": base_date - timedelta(days=6),
            "text": """Companion: Good morning Mdm. Tan! How are you feeling today?
Patient: Oh, very good thank you. I slept well.
Companion: That's wonderful. Did you go for your walk this morning?
Patient: Yes, I walked to MacPherson Community Garden. Saw the new flowers they planted.
Companion: Lovely! What did you have for breakfast?
Patient: I had kaya toast and a soft-boiled egg. And my kopi.
Companion: Did you take your morning medication?
Patient: Yes, I took both pills after breakfast. The white one and the small round one.
Companion: Excellent. Have a good day!""",
            "sentiment": 0.72, "memory": 0.95, "med": "yes",
            "sent_rationale": "Upbeat, detailed responses, engaged.",
            "mem_rationale": "Clearly recalled walking location and breakfast details. No contradictions.",
            "med_rationale": "Explicitly confirmed taking both medications with descriptions."
        },
        # Day 2 (Jul 31) - Good
        {
            "date": base_date - timedelta(days=5),
            "text": """Companion: Good morning Mdm. Tan! How are you?
Patient: Good good. A bit humid today but I'm okay.
Companion: Did you go for your walk?
Patient: Yes, to the garden near my block. MacPherson Garden. Same as always.
Companion: What did you eat for breakfast?
Patient: Toast and egg. My usual.
Companion: Did you remember your medication?
Patient: Yes, took them already. Donepezil and the blood pressure one.
Companion: Great! Talk tomorrow.""",
            "sentiment": 0.65, "memory": 0.92, "med": "yes",
            "sent_rationale": "Positive but slightly neutral due to weather comment.",
            "mem_rationale": "Consistently named MacPherson Garden. Breakfast slightly less detailed but consistent.",
            "med_rationale": "Named medications correctly, confirmed taken."
        },
        # Day 3 (Aug 1) - Slightly vague
        {
            "date": base_date - timedelta(days=4),
            "text": """Companion: Good morning! How are you feeling?
Patient: Okay lah. Same same.
Companion: Did you go for your walk today?
Patient: Oh... yes, I think I went to the garden. The one nearby.
Companion: What did you have for breakfast?
Patient: I think I had toast. Or maybe porridge? I can't remember exactly.
Companion: Did you take your medication?
Patient: Yes, I took them. I always take them.
Companion: Good. See you tomorrow.""",
            "sentiment": 0.35, "memory": 0.70, "med": "yes",
            "sent_rationale": "Neutral, less enthusiastic than previous days.",
            "mem_rationale": "Walk location vague ('the one nearby'). Breakfast uncertain between two options. Decline from previous days.",
            "med_rationale": "Confirmed but generic ('I always take them') rather than specific."
        },
        # Day 4 (Aug 2) - Vague, slightly down
        {
            "date": base_date - timedelta(days=3),
            "text": """Companion: Good morning Mdm. Tan. How are you today?
Patient: ...I'm here. A bit tired.
Companion: Did you manage your walk this morning?
Patient: Walk? Oh... maybe. I don't know if I went out today. Maybe yesterday?
Companion: What about breakfast?
Patient: I don't remember. Maybe I didn't eat yet? No, I think I ate something.
Companion: Did you take your morning medication?
Patient: ...Yes. I think so. The pills are on the table. I think I took them.
Companion: Okay, please rest well.""",
            "sentiment": 0.10, "memory": 0.45, "med": "unclear",
            "sent_rationale": "Flat affect, low energy, responses are slow and brief.",
            "mem_rationale": "Uncertain about walk (conflates with previous day). Breakfast completely unrecalled. Significant decline.",
            "med_rationale": "Hesitant and contradictory ('I think so' vs 'pills are on the table' — implies may not have taken)."
        },
        # Day 5 (Aug 3) - Mood down, memory poor, med unclear
        {
            "date": base_date - timedelta(days=2),
            "text": """Companion: Good morning. How are you feeling today?
Patient: Not so good. I feel... I don't know. A bit lost.
Companion: I'm sorry to hear that. Did you go for your walk?
Patient: No. I didn't feel like going out. The garden is too far.
Companion: It's right next to your block, isn't it?
Patient: Is it? I thought it was somewhere else. Never mind.
Companion: What did you have for breakfast?
Patient: ...Nothing. I forgot to eat.
Companion: Did you take your medication?
Patient: Which medication? I have so many. I don't know if I took them today.
Companion: The white one and the small round one. Same as always.
Patient: ...Maybe. I can't remember.""",
            "sentiment": -0.35, "memory": 0.25, "med": "unclear",
            "sent_rationale": "Negative mood, expresses confusion and feeling lost. First negative sentiment score.",
            "mem_rationale": "Incorrectly states garden is far (contradicts 7 days of consistent data). Forgot breakfast entirely. Severe decline.",
            "med_rationale": "Does not recognize medication reference. Completely unclear if taken."
        },
        # Day 6 (Aug 4) - Low mood, memory very poor, med unclear
        {
            "date": base_date - timedelta(days=1),
            "text": """Companion: Good morning Mdm. Tan. How are you today?
Patient: ...Who is this?
Companion: It's your CareLoop companion. We talk every morning.
Patient: Oh. Yes. Every morning. What do you want to ask?
Companion: Did you go for your walk today?
Patient: I don't go for walks. I don't like walking. I stay home.
Companion: But you usually go to MacPherson Garden?
Patient: No, that's not right. I never go there. You're confusing me with someone else.
Companion: What did you eat for breakfast?
Patient: I don't eat breakfast. I don't remember eating anything today.
Companion: Did you take your medication?
Patient: What medication? I don't take any medication. I'm not sick.""",
            "sentiment": -0.55, "memory": 0.10, "med": "no",
            "sent_rationale": "Hostile/confused tone, denies established routines. Strong negative sentiment.",
            "mem_rationale": "Denies walking habit entirely (contradicts 6 days of data). Denies medication history. Critical memory decline.",
            "med_rationale": "Explicitly denies taking medication. First clear 'no' confirmation."
        },
        # Day 7 (Aug 5) - Today, critical decline
        {
            "date": base_date,
            "text": """Companion: Good morning Mdm. Tan. I'm here for your daily check-in.
Patient: ...Okay. I'm very tired. I didn't sleep well.
Companion: I'm sorry. Did you go for your walk?
Patient: I went to the market. I walked around there. I bought some vegetables.
Companion: Oh, that's different from your usual garden walk. What did you eat for breakfast?
Patient: I don't know. I think I had something. Maybe bread? Or rice? I can't remember.
Companion: Did you take your medication this morning?
Patient: ...I don't know. The bottles are there. I don't know if I opened them today. Maybe yesterday I took them. I can't remember.""",
            "sentiment": -0.45, "memory": 0.20, "med": "unclear",
            "sent_rationale": "Fatigued, confused, but less hostile than yesterday. Still clearly distressed.",
            "mem_rationale": "Changed routine location (market instead of garden). Breakfast unrecalled. Some awareness of medication bottles but unclear if taken. Partial recovery from yesterday's total denial but still severely impaired.",
            "med_rationale": "Confused about timing ('maybe yesterday'). Unclear compliance."
        }
    ]

    for day in transcripts:
        session_id = str(uuid.uuid4())
        score_id = str(uuid.uuid4())
        date_str = day["date"].strftime("%Y-%m-%d")
        start_iso = day["date"].strftime("%Y-%m-%d %H:%M:%S")
        end_iso = (day["date"] + timedelta(minutes=5)).strftime("%Y-%m-%d %H:%M:%S")

        # Insert session
        c.execute(
            """INSERT INTO sessions (id, patient_id, started_at, ended_at, transcript_url, transcript_text, status)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (session_id, patient_id, start_iso, end_iso,
             f"cos://careloop/sessions/{session_id}.json", day["text"], "completed")
        )

        # Insert score
        rationale_json = json.dumps({
            "sentiment": {"score": day["sentiment"], "rationale": day["sent_rationale"]},
            "memory": {"score": day["memory"], "rationale": day["mem_rationale"]},
            "medication": {"confirmed": day["med"], "rationale": day["med_rationale"]}
        }, ensure_ascii=False)

        c.execute(
            """INSERT INTO scores (id, session_id, patient_id, scored_at, sentiment_score, sentiment_rationale,
               memory_score, memory_rationale, medication_confirmed, medication_rationale, raw_rationale_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (score_id, session_id, patient_id, date_str, day["sentiment"], day["sent_rationale"],
             day["memory"], day["mem_rationale"], day["med"], day["med_rationale"], rationale_json)
        )

    # --- Alerts (triggered by Agent 3 based on thresholds) ---
    alerts = [
        (patient_id, "cognitive_decline", "Memory score dropped from 0.95 to 0.20 over 7 days. Patient contradicted established routines and denied habitual behaviors.", "high", False),
        (patient_id, "med_miss", "Medication compliance unclear on Aug 3, Aug 5. Explicitly denied medication on Aug 4. Critical missed dose pattern.", "critical", False),
        (patient_id, "mood_drop", "Sentiment score declined from +0.72 to -0.55. Patient expressed confusion, fatigue, and feeling 'lost'.", "high", False),
    ]

    for patient_id, alert_type, detail, severity, resolved in alerts:
        c.execute(
            """INSERT INTO alerts (id, patient_id, type, detail, severity, resolved)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (str(uuid.uuid4()), patient_id, alert_type, detail, severity, resolved)
        )

    # --- Appointment (auto-scheduled by Agent 3 due to decline) ---
    appt_id = str(uuid.uuid4())
    appt_iso = (base_date + timedelta(days=2)).strftime("%Y-%m-%d %H:%M:%S")
    c.execute(
        """INSERT INTO appointments (id, patient_id, scheduled_at, status, source, reason)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (appt_id, patient_id, appt_iso, "scheduled", "auto",
         "Auto-scheduled: Memory score declined 0.75 points over 7 days. Medication compliance failed. Mood trend negative. Recommend cognitive assessment and medication review.")
    )

    conn.commit()
    conn.close()
    print(f"[OK] Seeded database: {DB_PATH}")
    print(f"     Patient: Mdm. Tan Siew Hwa ({patient_id})")
    print(f"     7 sessions | 7 scores | 3 alerts | 1 appointment")

if __name__ == "__main__":
    init_db()
    seed()
