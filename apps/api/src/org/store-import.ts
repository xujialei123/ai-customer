/**
 * 把门店表格拆成可写入的行和失败行。
 * 失败行留在结果里，不在这里悄悄丢掉。空行不是失败。
 */
import type { StoreInput } from "./org.service";

export interface StoreImportError {
  row: number;
  store_code: string;
  message: string;
}

export interface ParsedStoreImport {
  rows: { row: number; input: StoreInput }[];
  errors: StoreImportError[];
}

const headers: Record<string, keyof StoreInput> = {
  store_code: "store_code",
  编号: "store_code",
  name: "name",
  名称: "name",
  address: "address",
  地址: "address",
  contact_name: "contact_name",
  联系人: "contact_name",
  contact_phone: "contact_phone",
  电话: "contact_phone",
  region: "region",
  区域: "region",
  status: "status",
  状态: "status",
  saas_store_id: "saas_store_id",
  saas门店: "saas_store_id",
};

/** 表头用中文或英文字段名都可以。同一编号出现两次时，后面的行记成失败。 */
export function parseStoreCsv(csv: string): ParsedStoreImport {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) return { rows: [], errors: [{ row: 1, store_code: "", message: "表格是空的" }] };
  const columns = splitCsvLine(lines[0]).map((cell) => headers[cell.trim()]);
  const unknown = splitCsvLine(lines[0]).filter((cell) => cell.trim() && !headers[cell.trim()]);
  if (unknown.length > 0) {
    return { rows: [], errors: [{ row: 1, store_code: "", message: `表头有不认识的列：${unknown.join("、")}` }] };
  }
  if (!columns.includes("store_code") || !columns.includes("name") || !columns.includes("address")) {
    return { rows: [], errors: [{ row: 1, store_code: "", message: "表头需要编号、名称、地址" }] };
  }
  const rows: ParsedStoreImport["rows"] = [];
  const errors: StoreImportError[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((line, index) => {
    const row = index + 2;
    const cells = splitCsvLine(line);
    const value = (key: keyof StoreInput) => {
      const at = columns.indexOf(key);
      return at >= 0 ? (cells[at] ?? "").trim() : "";
    };
    const storeCode = value("store_code");
    const name = value("name");
    const address = value("address");
    if (!storeCode || !name || !address) {
      errors.push({ row, store_code: storeCode, message: "编号、名称、地址都要填" });
      return;
    }
    if (storeCode.length > 64 || name.length > 80 || address.length > 200) {
      errors.push({ row, store_code: storeCode, message: "编号、名称或地址超长" });
      return;
    }
    if (seen.has(storeCode)) {
      errors.push({ row, store_code: storeCode, message: "表格里编号重复" });
      return;
    }
    seen.add(storeCode);
    const status = value("status");
    if (status && status !== "active" && status !== "paused" && status !== "closed") {
      errors.push({ row, store_code: storeCode, message: "状态只能是 active、paused 或 closed" });
      return;
    }
    const phone = value("contact_phone");
    if (phone.length > 20) {
      errors.push({ row, store_code: storeCode, message: "电话超长" });
      return;
    }
    rows.push({
      row,
      input: {
        store_code: storeCode,
        name,
        address,
        contact_name: value("contact_name") || undefined,
        contact_phone: phone || undefined,
        region: value("region") || undefined,
        status: status ? (status as StoreInput["status"]) : undefined,
        saas_store_id: value("saas_store_id") || undefined,
      },
    });
  });
  if (rows.length + errors.length > 500) {
    return { rows: [], errors: [{ row: 1, store_code: "", message: "一次最多 500 行" }] };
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
