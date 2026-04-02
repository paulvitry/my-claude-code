import { Skill } from "./loader.js";

export function matchSkills(userMessage: string, skills: Skill[]): Skill[] {
  const lower = userMessage.toLowerCase();

  return skills.filter((skill) => {
    try {
      const regex = new RegExp(skill.trigger, "i");
      return regex.test(lower);
    } catch {
      // Fallback: treat trigger as comma-separated keywords
      const keywords = skill.trigger.split("|").map((k) => k.trim().toLowerCase());
      return keywords.some((kw) => lower.includes(kw));
    }
  });
}
