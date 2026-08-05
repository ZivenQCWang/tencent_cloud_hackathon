/**
 * Shared database helper — avoids path/import issues across agents.
 */

import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sqlite3 = require('sqlite3');

export const DB_PATH = path.resolve(__dirname, '../database/careloop.db');
export { sqlite3 };
