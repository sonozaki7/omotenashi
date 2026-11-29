/** Small interchange file from the optional local Codex / Claude Code connector. */
export interface Curriculum {
  schemaVersion: 1;
  provider: "codex" | "claude";
  title: string;
  sourceText: string;
  lessons: Array<{ title: string; excerpt: string }>;
}

export function parseCurriculum(value: unknown): Curriculum {
  const object = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  if (!object || Object.keys(object).some(key => !["schemaVersion", "provider", "title", "sourceText", "lessons"].includes(key))
    || object.schemaVersion !== 1 || !["codex", "claude"].includes(String(object.provider))
    || typeof object.title !== "string" || !object.title.trim() || object.title.length > 160
    || typeof object.sourceText !== "string" || !object.sourceText.trim() || object.sourceText.length > 30_000
    || !Array.isArray(object.lessons) || object.lessons.length < 1 || object.lessons.length > 5) throw new Error("Choose a curriculum JSON exported by the Codex or Claude connector.");
  for (const lesson of object.lessons) {
    if (!lesson || typeof lesson !== "object" || Array.isArray(lesson) || Object.keys(lesson).some(key => !["title", "excerpt"].includes(key))
      || typeof lesson.title !== "string" || !lesson.title.trim() || lesson.title.length > 160
      || typeof lesson.excerpt !== "string" || !lesson.excerpt.trim() || lesson.excerpt.length > 1500
      || !object.sourceText.includes(lesson.excerpt)) throw new Error("A lesson is invalid or contains text that is not an exact quote from your source. Nothing was imported.");
  }
  return object as unknown as Curriculum;
}

export function curriculumText(curriculum: Curriculum): string {
  const provider = curriculum.provider === "codex" ? "Codex" : "Claude Code";
  return `Prepared with ${provider}. Review against your source before using in service. AI lesson titles are suggestions; quoted passages are from your supplied material.\n\n`
    + curriculum.lessons.map((lesson, index) => `${index + 1}. ${lesson.title}\n${lesson.excerpt}\nPractice: explain this passage in your own words, then check it against the source.`).join("\n\n");
}
