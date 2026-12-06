import "server-only";

import { getDatabase } from "./database";

type Factory = { _id: string; name: string; nameKey: string; revision: number; stockVersion?: number };

export function factories() {
  return getDatabase().collection<Factory>("warehouse_factories");
}

export function getFactories() {
  return factories().find({}, { projection: { name: 1, revision: 1 } }).sort({ name: 1, _id: 1 }).toArray();
}

let index: Promise<string> | undefined;
export function ensureFactoryIndex() {
  index ??= factories().createIndex({ nameKey: 1 }, { unique: true }).catch((error: unknown) => {
    index = undefined;
    throw error;
  });
  return index;
}
