// Kickoff Clash — make.fun entry point (Node 22, stdlib only).
//
// Copies game/ and screenshots/ from this repo into $MAKEFUN_OUTPUT_DIR
// (fallback /output), then builds /output/dossier.json with the vendor
// dossier builder. On a DossierError it prints every refusal it can find
// by re-checking the same caps itself, and exits 1.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildDossier, DossierError } from "./vendor/makefun-game.ts";

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const ROOT = resolve(import.meta.dirname ?? ".");
const OUT = process.env.MAKEFUN_OUTPUT_DIR
  ? resolve(process.env.MAKEFUN_OUTPUT_DIR)
  : "/output";

function copyTree(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  cpSync(src, dest, { recursive: true, force: true });
}

// Walk a directory tree, returning relative paths of every entry.
function walk(dir: string, base: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = base ? `${base}/${name}` : name;
    const st = statSync(full);
    out.push(rel);
    if (st.isDirectory()) walk(full, rel, out);
  }
}

function checkCaps(gameDir: string, shotsDir: string): string[] {
  const problems: string[] = [];
  const isJpeg = (b: Buffer) => b.length >= 2 && b[0] === 0xff && b[1] === 0xd8;
  const isPng = (b: Buffer) =>
    b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

  // game/index.html must exist.
  if (!existsSync(join(gameDir, "index.html"))) {
    problems.push("game/index.html: missing");
  }

  // game/ file and path caps.
  if (existsSync(gameDir)) {
    const entries: string[] = [];
    walk(gameDir, "", entries);
    let files = 0, bytes = 0;
    for (const rel of entries) {
      const full = join(gameDir, rel);
      const st = statSync(full);
      if (Buffer.byteLength(rel, "utf8") > CAPS.game_path_max_bytes) {
        problems.push(`game/${rel}: path of ${Buffer.byteLength(rel, "utf8")} bytes, over the ${CAPS.game_path_max_bytes} allowed (game_path_max_bytes)`);
      }
      if (st.isFile()) {
        files++;
        bytes += st.size;
      }
    }
    if (files > CAPS.game_max_files) {
      problems.push(`game/: holds more than the ${CAPS.game_max_files} files allowed (game_max_files)`);
    }
    if (bytes > CAPS.game_max_bytes) {
      problems.push(`game/: its files come to more than the ${CAPS.game_max_bytes} bytes allowed (game_max_bytes)`);
    }
  } else {
    problems.push("game/: no such directory");
  }

  // screenshots/ caps: present, at most 4, each at most 256 KiB, PNG/JPEG magic.
  if (!existsSync(shotsDir)) {
    problems.push("screenshots/: no such directory");
  } else {
    const names = readdirSync(shotsDir)
      .filter((n) => statSync(join(shotsDir, n)).isFile())
      .sort();
    if (names.length === 0) problems.push("screenshots/: no screenshots present");
    if (names.length > CAPS.screenshots.max) {
      problems.push(`screenshots/: ${names.length} images, over the ${CAPS.screenshots.max} allowed (screenshots.max)`);
    }
    for (const name of names) {
      const full = join(shotsDir, name);
      const buf = readFileSync(full);
      if (buf.length > CAPS.screenshots.max_bytes) {
        problems.push(`screenshots/${name}: ${buf.length} bytes, over the ${CAPS.screenshots.max_bytes} allowed (screenshots.max_bytes)`);
      }
      if (!isJpeg(buf) && !isPng(buf)) {
        problems.push(`screenshots/${name}: not a PNG or JPEG (bad magic bytes)`);
      }
    }
  }
  return problems;
}

function main(): void {
  mkdirSync(OUT, { recursive: true });
  copyTree(join(ROOT, "game"), join(OUT, "game"));
  copyTree(join(ROOT, "screenshots"), join(OUT, "screenshots"));
  const gameFiles = readdirSync(join(OUT, "game")).length;
  const shotFiles = readdirSync(join(OUT, "screenshots")).length;
  console.log(`copied game/ (${gameFiles} top-level entries) and screenshots/ (${shotFiles} files) to ${OUT}`);

  try {
    const dossier = buildDossier(OUT, CAPS);
    writeFileSync(join(OUT, "dossier.json"), dossier);
    console.log(`dossier written: ${join(OUT, "dossier.json")} (${dossier.length} bytes)`);
  } catch (err) {
    if (err instanceof DossierError) {
      console.error(`DossierError: ${err.message}`);
      const found = checkCaps(join(OUT, "game"), join(OUT, "screenshots"));
      for (const p of found) console.error(`refusal: ${p}`);
      if (found.length === 0) console.error("refusal: (no cap problem found by re-check; see error above)");
      process.exit(1);
    }
    throw err;
  }
}

main();
