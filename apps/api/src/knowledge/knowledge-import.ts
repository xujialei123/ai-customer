/**
 * 把知识表格拆成草稿和失败行。
 * 类别不在固定名单里就整行失败，避免价格表被记成别的类。
 */
export const KNOWLEDGE_CATEGORIES = [
  "服务范围",
  "价格",
  "时效",
  "洗涤与护理",
  "团购使用规则",
  "取送流程",
  "售后原则",
  "投诉升级",
  "话术",
] as const;

export interface KnowledgeImportError {
  row: number;
  title: string;
  message: string;
}

export interface KnowledgeImportDraft {
  row: number;
  title: string;
  category: (typeof KNOWLEDGE_CATEGORIES)[number];
  body: string;
}

const headers: Record<string, "title" | "category" | "body"> = {
  标题: "title",
  title: "title",
  类别: "category",
  category: "category",
  正文: "body",
  body: "body",
};

/** 缺标题、缺正文、类别不认识的行都留下。空行不算失败。 */
export function parseKnowledgeCsv(csv: string): { rows: KnowledgeImportDraft[]; errors: KnowledgeImportError[] } {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) return { rows: [], errors: [{ row: 1, title: "", message: "表格是空的" }] };
  const headerCells = splitCsvLine(lines[0]);
  const unknown = headerCells.filter((cell) => cell.trim() && !headers[cell.trim()]);
  if (unknown.length > 0) {
    return { rows: [], errors: [{ row: 1, title: "", message: `表头有不认识的列：${unknown.join("、")}` }] };
  }
  const columns = headerCells.map((cell) => headers[cell.trim()]);
  if (!columns.includes("title") || !columns.includes("category") || !columns.includes("body")) {
    return { rows: [], errors: [{ row: 1, title: "", message: "表头需要标题、类别、正文" }] };
  }
  const rows: KnowledgeImportDraft[] = [];
  const errors: KnowledgeImportError[] = [];
  lines.slice(1).forEach((line, index) => {
    const row = index + 2;
    const cells = splitCsvLine(line);
    const value = (key: "title" | "category" | "body") => {
      const at = columns.indexOf(key);
      return at >= 0 ? (cells[at] ?? "").trim() : "";
    };
    const title = value("title");
    const category = value("category");
    const body = value("body");
    if (!title || !body) {
      errors.push({ row, title, message: "标题和正文都要填" });
      return;
    }
    if (title.length > 120 || body.length > 20_000) {
      errors.push({ row, title, message: "标题或正文超长" });
      return;
    }
    if (!KNOWLEDGE_CATEGORIES.includes(category as KnowledgeImportDraft["category"])) {
      errors.push({ row, title, message: "类别不在名单里" });
      return;
    }
    rows.push({ row, title, category: category as KnowledgeImportDraft["category"], body });
  });
  if (rows.length + errors.length > 200) {
    return { rows: [], errors: [{ row: 1, title: "", message: "一次最多 200 篇" }] };
  }
  return { rows, errors };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "\"") {
      if (quoted && line[index + 1] === "\"") {
        current += "\"";
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}
