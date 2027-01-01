/**
 * The agent guide lives in one place: `skills/canvas/SKILL.md`. An agent that
 * installs that file as a skill and an agent that fetches `/skill.md` read the
 * same text, and `shared/skill.test.ts` fails if the two ever drift.
 */
import skill from "../skills/canvas/SKILL.md?raw";

export const CANVAS_SKILL: string = skill;
