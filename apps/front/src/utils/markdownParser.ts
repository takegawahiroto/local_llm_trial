export type ReleaseNote = {
  date: string;
  title: string;
  description: string;
};

export function parseReleaseNotes(releaseNotesText: string): ReleaseNote[] {
  const normalized = `\n${releaseNotesText}`;
  const parts = normalized.split(/\n(?=# )/);

  const sliced = parts.map((p) => p.trim()).filter((p) => p.startsWith("# "));

  const parsed: ReleaseNote[] = sliced.map((block) => {
    const firstLineEnd = block.indexOf("\n");
    const headerLine = block.slice(0, firstLineEnd).trim();

    let mdContent = block.slice(firstLineEnd + 1).trimStart();
    mdContent = mdContent.replace(/\n?^---\s*$/gm, "").trimEnd();

    const [, dateAndTitle] = headerLine.split("# ");
    const [date, title] = dateAndTitle.split(" - ").map((s) => s.trim());
    return {
      date,
      title,
      description: mdContent,
    };
  });

  return parsed;
}
