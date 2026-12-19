// A baby's folder: form.json + guide.md (how it looks and sounds) + bible.md (its world and story rules).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readForm(dir) {
  const f = JSON.parse(readFileSync(join(dir, 'form.json'), 'utf8'));
  return { ...f, style: { guide: readFileSync(join(dir, 'guide.md'), 'utf8'), bible: readFileSync(join(dir, 'bible.md'), 'utf8') } };
}
