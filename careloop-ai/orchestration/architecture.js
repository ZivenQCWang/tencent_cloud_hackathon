/*
 * CareLoop AI - Architecture Diagram
 * 
 * Visualizes the three-agent chain with the Tencent Cloud services each box maps to.
 * Used in demo and pitch materials.
 */

const ARCHITECTURE = `
================================================================================
                       CareLoop AI - System Architecture
================================================================================

   [Senior User]          [Caregiver]            [Clinician]
        |                      |                       |
        | voice                | web/dashboard          | calendar
        |                      |                       |
        v                      v                       v
  +-----------+          +-------------+        +-------------+
  | Tencent   |          | EdgeOne     |        | Mock EMR    |
  | Cloud ASR |          | Pages       |        | Calendar    |
  | + Hunyuan |          | (Dashboard) |        | (REST API)  |
  | + TTS     |          +-------------+        +-------------+
  +-----------+                ^                       ^
        |                      |                       |
        | transcript           | scores, alerts,       | appointments
        v                      | appointments          |
  +-----------+                |                       |
  | COS       |                |                       |
  | (Storage) |                |                       |
  +-----------+                |                       |
        |                      |                       |
        v                      |                       |
  ============================================         |
  == AGENT 1 ==    AGENT 2 ==    AGENT 3 ==          |
  == Companion ==  Evaluator == Coordinator ==       |
  ============================================         |
        |               |             |              |
        +--transcript---+--scores-----+--notify------+
                        |             |
                        v             v
                  +-----------+   +-----------+
                  | TDSQL-C   |   | Slack /   |
                  | (MySQL)   |   | Discord / |
                  +-----------+   | Telegram  |
                                  +-----------+

================================================================================
Handoff Triggers:
  Agent 1 finishing check-in  --> Agent 2 (event: session.completed)
  Agent 2 finishing scoring    --> Agent 3 (event: score.persisted)
  Agent 3 generating alerts    --> Slack/Discord webhook (event: alert.created)
================================================================================
`;

console.log(ARCHITECTURE);
export default ARCHITECTURE;