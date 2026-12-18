import { gunzipSync } from "node:zlib";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

function fail(message) {
  console.error(`[iazar-autopilot] ${message}`);
  process.exit(1);
}

const packed = (process.env.AUTOPILOT_SECRET || "").trim();
if (!packed) fail("falta AUTOPILOT_SECRET");

let payload;
try {
  payload = JSON.parse(packed);
} catch {
  fail("AUTOPILOT_SECRET no tiene el formato esperado");
}
if (!payload || typeof payload.s !== "string" || typeof payload.b !== "string") {
  fail("AUTOPILOT_SECRET no contiene los campos necesarios");
}

const marker = "\n#FILEBREAK#\n";
const decoded = gunzipSync(Buffer.from(payload.b, "base64")).toString("utf8");
const index = decoded.indexOf(marker);
if (index < 0) fail("El paquete de codigo esta danado");

const dir = mkdtempSync(join(tmpdir(), "iazar-"));
const scriptsDir = join(dir, "scripts");
mkdirSync(scriptsDir, { recursive: true });
writeFileSync(join(dir, "iazar_core.py"), decoded.slice(0, index), "utf8");
const autopilotPath = join(scriptsDir, "autopilot.py");
writeFileSync(autopilotPath, decoded.slice(index + marker.length), "utf8");

const args = [autopilotPath];
if (process.env.DRY_RUN === "1") args.push("--dry-run");
const env = {
  ...process.env,
  AUTOPILOT_SECRET: payload.s,
  PYTHONIOENCODING: "utf-8",
  PYTHONDONTWRITEBYTECODE: "1",
};
const checkDeps = spawnSync("python3", ["-c", "import openpyxl"], {
  stdio: "ignore",
  env,
});
if (checkDeps.status !== 0) {
  const install = spawnSync(
    "python3",
    ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "openpyxl"],
    { stdio: "inherit", env },
  );
  if (install.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    fail("no se pudo instalar openpyxl");
  }
}
const result = spawnSync("python3", args, { stdio: "inherit", env });
rmSync(dir, { recursive: true, force: true });
if (result.error) {
  console.error(`[iazar-autopilot] no se pudo ejecutar python3: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
