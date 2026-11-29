// main.ts — menyerahkan game Duel Elemen (Bara vs Ombak) ke folder output:
// menyalin folder game dan screenshots, lalu membangun dossier.json
// lewat fungsi buildDossier dari library vendor/makefun-game.ts.
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000
};

try {
  await mkdir(outputDir, { recursive: true });
  await cp(join(here, 'game'), join(outputDir, 'game'), { recursive: true });
  await cp(join(here, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
  const dossier = await buildDossier(outputDir, caps);
  await writeFile(join(outputDir, 'dossier.json'), dossier);
} catch (error) {
  console.error(error);
  process.exit(1);
}
