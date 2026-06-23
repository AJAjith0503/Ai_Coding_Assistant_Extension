export type Chunk = {
  id: string;
  path: string;
  content: string;
  embedding: number[];
};

let STORE: Chunk[] = [];

export function addChunks(chunks: Chunk[]) {
  STORE.push(...chunks);
}

export function getStore() {
  return STORE;
}

export function clearStore() {
  STORE = [];
}
