// Loads the field file once and each well's file the first time it is opened.
import type { Field, Well } from "./types";

const base = import.meta.env.BASE_URL + "data/";
const wells = new Map<string, Promise<Well>>();
let field: Field | null = null;

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(base + path);
  if (!response.ok) throw new Error(path + ": " + response.status);
  return response.json() as Promise<T>;
}

export async function loadField(): Promise<Field> {
  field = await getJson<Field>("field.json");
  return field;
}

export function loadWell(name: string): Promise<Well> {
  if (!field) throw new Error("The field file is read first");
  const listed = field.wells.find((w) => w.name === name);
  if (!listed) return Promise.reject(new Error("No well " + name));
  let pending = wells.get(name);
  if (!pending) {
    pending = getJson<Well>("wells/" + listed.file);
    pending.catch(() => wells.delete(name));
    wells.set(name, pending);
  }
  return pending;
}

export const loadAllWells = (names: string[]) => Promise.all(names.map(loadWell));
