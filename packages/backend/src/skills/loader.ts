import * as fs from "fs/promises";
import * as path from "path";
import matter from "gray-matter";

export interface Skill {
  name: string;
  trigger: string;
  description: string;
  content: string;
  filePath: string;
}

export async function loadSkills(skillsDir?: string): Promise<Skill[]> {
  const dir = skillsDir || path.resolve(process.cwd(), "skills");

  try {
    const files = await fs.readdir(dir);
    const mdFiles = files.filter((f) => f.endsWith(".md"));

    const skills: Skill[] = [];

    for (const file of mdFiles) {
      const filePath = path.join(dir, file);
      const raw = await fs.readFile(filePath, "utf-8");
      const { data, content } = matter(raw);

      if (data.name && data.trigger && data.description) {
        skills.push({
          name: data.name,
          trigger: data.trigger,
          description: data.description,
          content: content.trim(),
          filePath,
        });
      }
    }

    return skills;
  } catch {
    return [];
  }
}
