/* Minimal .env loader for the payment backend (no dependencies). */
"use strict";
const fs = require("node:fs");

function parseEnv(text) {
  const out = {};
  String(text || "").split(/\r?\n/).forEach(line => {
    const s = line.trim();
    if (!s || s.startsWith("#")) return;
    const eq = s.indexOf("=");
    if (eq === -1) return;
    const key = s.slice(0, eq).trim();
    let val = s.slice(eq + 1).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return;
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      const hash = val.indexOf(" #");
      if (hash !== -1) val = val.slice(0, hash).trim();
    }
    out[key] = val;
  });
  return out;
}

function loadEnvFile(filePath, target) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  const values = parseEnv(fs.readFileSync(filePath, "utf8"));
  Object.keys(values).forEach(key => {
    if (target[key] === undefined) target[key] = values[key];
  });
  return true;
}

module.exports = { parseEnv, loadEnvFile };
