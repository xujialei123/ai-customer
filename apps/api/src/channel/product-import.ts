/**
 * 把商品映射表格拆成草稿行和失败行。
 * 这里不决定审核结果。导入进去的映射一律还是草稿，避免表格直接生效。
 */
export interface ProductImportError {
  row: number;
  external_product_id: string;
  message: string;
}

export interface ProductImportDraft {
  row: number;
  accountName: string;
  externalProductId: string;
  name: string;
  storeCode: string;
}

const headers: Record<string, "account" | "product" | "name" | "store"> = {
  平台账号: "account",
  account: "account",
  平台商品号: "product",
  external_product_id: "product",
  商品名称: "name",
  name: "name",
  门店编号: "store",
  store_code: "store",
};

/** 同一平台账号下的商品号重复时，后面的行记失败，不覆盖前一行。 */
export function parseProductCsv(csv: string): { rows: ProductImportDraft[]; errors: ProductImportError[] } {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) {
    return { rows: [], errors: [{ row: 1, external_product_id: "", message: "表格是空的" }] };
  }
  const headerCells = splitCsvLine(lines[0]);
  const unknown = headerCells.filter((cell) => cell.trim() && !headers[cell.trim()]);
  if (unknown.length > 0) {
    return { rows: [], errors: [{ row: 1, external_product_id: "", message: `表头有不认识的列：${unknown.join("、")}` }] };
  }
  const columns = headerCells.map((cell) => headers[cell.trim()]);
  if (!columns.includes("account") || !columns.includes("product") || !columns.includes("name")) {
    return { rows: [], errors: [{ row: 1, external_product_id: "", message: "表头需要平台账号、平台商品号、商品名称" }] };
  }
  const rows: ProductImportDraft[] = [];
  const errors: ProductImportError[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((line, index) => {
    const row = index + 2;
    const cells = splitCsvLine(line);
    const value = (key: "account" | "product" | "name" | "store") => {
      const at = columns.indexOf(key);
      return at >= 0 ? (cells[at] ?? "").trim() : "";
    };
    const accountName = value("account");
    const externalProductId = value("product");
    const name = value("name");
    if (!accountName || !externalProductId || !name) {
      errors.push({ row, external_product_id: externalProductId, message: "平台账号、平台商品号、商品名称都要填" });
      return;
    }
    if (externalProductId.length > 80 || name.length > 120 || accountName.length > 80) {
      errors.push({ row, external_product_id: externalProductId, message: "平台账号、商品号或名称超长" });
      return;
    }
    const key = `${accountName}\n${externalProductId}`;
    if (seen.has(key)) {
      errors.push({ row, external_product_id: externalProductId, message: "表格里同一账号的商品号重复" });
      return;
    }
    seen.add(key);
    rows.push({ row, accountName, externalProductId, name, storeCode: value("store") });
  });
  if (rows.length + errors.length > 500) {
    return { rows: [], errors: [{ row: 1, external_product_id: "", message: "一次最多 500 行" }] };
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
