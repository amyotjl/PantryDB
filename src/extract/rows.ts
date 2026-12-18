export interface OcrLine {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * OCR returns the item names and the prices of a receipt as separate text
 * fragments. This puts fragments that sit at the same height back on one row,
 * left to right, so "WHL MLK 2L" and "4.59" become "WHL MLK 2L  4.59".
 */
export function groupRows(lines: OcrLine[]): string[] {
  const usable = lines.filter((l) => l.text.trim() && l.height > 0);
  if (!usable.length) return [];

  const heights = usable.map((l) => l.height).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)];
  const tolerance = medianHeight * 0.6;

  const sorted = usable
    .map((l) => ({ ...l, cy: l.top + l.height / 2 }))
    .sort((a, b) => a.cy - b.cy);

  const rows: { cy: number; parts: typeof sorted }[] = [];
  for (const line of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(line.cy - row.cy) <= tolerance) {
      row.parts.push(line);
      row.cy = row.parts.reduce((sum, p) => sum + p.cy, 0) / row.parts.length;
    } else {
      rows.push({ cy: line.cy, parts: [line] });
    }
  }

  return rows.map((row) =>
    row.parts
      .sort((a, b) => a.left - b.left)
      .map((p) => p.text.trim())
      .join('  '),
  );
}
