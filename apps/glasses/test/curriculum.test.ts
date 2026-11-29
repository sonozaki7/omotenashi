import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCurriculum, curriculumText } from '../src/curriculum';

const fixture = { schemaVersion: 1, provider: 'claude', title: 'First shift', sourceText: 'Greet guests warmly. Check dietary questions with the kitchen.', lessons: [{ title: 'Welcome', excerpt: 'Greet guests warmly.' }] };
test('curriculum import preserves quoted source and labels its real connector', () => {
  const curriculum = parseCurriculum(fixture);
  assert.match(curriculumText(curriculum), /Claude Code/);
  assert.match(curriculumText(curriculum), /Greet guests warmly\./);
  assert.match(curriculumText(parseCurriculum({ ...fixture, provider: 'codex' })), /Codex/);
});
test('invented facts, unknown fields and unsafe curriculum shapes are rejected', () => {
  assert.throws(() => parseCurriculum({ ...fixture, lessons: [{ title: 'Danger', excerpt: 'This dish is allergy safe.' }] }));
  assert.throws(() => parseCurriculum({ ...fixture, provider: 'pretend' }));
  assert.throws(() => parseCurriculum({ ...fixture, command: 'execute this' }));
  assert.throws(() => parseCurriculum({ ...fixture, sourceText: 'x'.repeat(30001) }));
  assert.throws(() => parseCurriculum({ ...fixture, lessons: [] }));
  assert.throws(() => parseCurriculum(null));
});
