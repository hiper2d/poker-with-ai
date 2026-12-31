/**
 * An in-memory stand-in for the part of Firestore this app uses: documents, subcollections,
 * merge and dotted-path updates, `==` queries, ordering by id, batches and transactions.
 * Local play and tests only (lib/local/mode.ts). Everything is gone when the server stops.
 *
 * It keeps the rules that have caught us before: reads return copies, `update` fails on a
 * missing document, a transaction must read before it writes, and one whose documents changed
 * underneath it runs again.
 */
import type { Firestore } from 'firebase-admin/firestore';

type Data = Record<string, unknown>;
type Entry = { data: Data; version: number };
type Write = () => void;

const MAX_ATTEMPTS = 5;

function isPlain(value: unknown): value is Data {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function copy<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copy) as T;
  if (value instanceof Date) return new Date(value) as T;
  if (!isPlain(value)) return value;
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, copy(v)]),
  ) as T;
}

const sentinel = (value: unknown): string =>
  value && typeof value === 'object' && !isPlain(value) ? value.constructor.name : '';

function assign(target: Data, key: string, value: unknown): void {
  const kind = sentinel(value);
  if (kind === 'DeleteTransform') delete target[key];
  else if (kind === 'ArrayUnionTransform') {
    const current = Array.isArray(target[key]) ? (target[key] as unknown[]) : [];
    const added = (value as { elements: unknown[] }).elements.filter(
      (e) => !current.some((c) => JSON.stringify(c) === JSON.stringify(e)),
    );
    target[key] = [...current, ...copy(added)];
  } else if (value !== undefined) target[key] = copy(value);
}

function merge(target: Data, patch: Data): void {
  for (const [key, value] of Object.entries(patch)) {
    if (isPlain(value) && isPlain(target[key])) merge(target[key] as Data, value);
    else assign(target, key, value);
  }
}

export class MemoryDb {
  private docs = new Map<string, Entry>();
  private clock = 0;

  settings(): void {}

  collection(path: string): MemoryQuery {
    return new MemoryQuery(this, path);
  }

  // ---- storage, used by the refs below ----

  read(path: string): Data | undefined {
    const entry = this.docs.get(path);
    return entry && copy(entry.data);
  }

  version(path: string): number {
    return this.docs.get(path)?.version ?? 0;
  }

  write(path: string, data: Data, options?: { merge?: boolean }): void {
    const next: Data = options?.merge ? (this.read(path) ?? {}) : {};
    if (options?.merge) merge(next, data);
    else for (const [key, value] of Object.entries(data)) assign(next, key, value);
    this.docs.set(path, { data: next, version: ++this.clock });
  }

  patch(path: string, data: Data): void {
    const next = this.read(path);
    if (!next) throw new Error(`NOT_FOUND: no document to update: ${path}`);
    for (const [field, value] of Object.entries(data)) {
      const parts = field.split('.');
      let target = next;
      for (const part of parts.slice(0, -1)) {
        if (!isPlain(target[part])) target[part] = {};
        target = target[part] as Data;
      }
      assign(target, parts[parts.length - 1], value);
    }
    this.docs.set(path, { data: next, version: ++this.clock });
  }

  remove(path: string): void {
    this.docs.delete(path);
  }

  /** Paths of the documents directly inside a collection, in id order. */
  list(collection: string): string[] {
    const prefix = `${collection}/`;
    return [...this.docs.keys()].filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).sort();
  }

  async recursiveDelete(ref: MemoryDoc): Promise<void> {
    for (const path of [...this.docs.keys()]) {
      if (path === ref.path || path.startsWith(`${ref.path}/`)) this.docs.delete(path);
    }
  }

  batch() {
    const writes: Write[] = [];
    return {
      set: (ref: MemoryDoc, data: Data, options?: { merge?: boolean }) => void writes.push(() => this.write(ref.path, data, options)),
      update: (ref: MemoryDoc, data: Data) => void writes.push(() => this.patch(ref.path, data)),
      delete: (ref: MemoryDoc) => void writes.push(() => this.remove(ref.path)),
      commit: async () => writes.forEach((write) => write()),
    };
  }

  async runTransaction<T>(body: (tx: MemoryTransaction) => Promise<T>): Promise<T> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const tx = new MemoryTransaction(this);
      const result = await body(tx);
      if (tx.commit()) return result;
    }
    throw new Error('ABORTED: too much contention on these documents');
  }
}

class MemoryTransaction {
  private seen = new Map<string, number>();
  private asked: { query: MemoryQuery; found: string }[] = [];
  private writes: Write[] = [];

  constructor(private db: MemoryDb) {}

  async get(ref: MemoryDoc): Promise<MemorySnapshot>;
  async get(ref: MemoryQuery): ReturnType<MemoryQuery['get']>;
  async get(ref: MemoryDoc | MemoryQuery): Promise<unknown> {
    if (this.writes.length) throw new Error('Firestore transactions require all reads to be executed before all writes.');
    if (ref instanceof MemoryQuery) {
      this.asked.push({ query: ref, found: ref.fingerprint() });
      return ref.get();
    }
    this.seen.set(ref.path, this.db.version(ref.path));
    return ref.get();
  }
  set(ref: MemoryDoc, data: Data, options?: { merge?: boolean }): this {
    this.writes.push(() => this.db.write(ref.path, data, options));
    return this;
  }
  update(ref: MemoryDoc, data: Data): this {
    this.writes.push(() => this.db.patch(ref.path, data));
    return this;
  }
  delete(ref: MemoryDoc): this {
    this.writes.push(() => this.db.remove(ref.path));
    return this;
  }
  /** False when a document it read, or what a query finds, has changed since: the caller runs the body again. */
  commit(): boolean {
    for (const [path, version] of this.seen) if (this.db.version(path) !== version) return false;
    if (this.asked.some(({ query, found }) => query.fingerprint() !== found)) return false;
    this.writes.forEach((write) => write());
    return true;
  }
}

class MemorySnapshot {
  constructor(readonly ref: MemoryDoc, private stored: Data | undefined) {}
  get id(): string {
    return this.ref.id;
  }
  get exists(): boolean {
    return this.stored !== undefined;
  }
  data(): Data | undefined {
    return copy(this.stored);
  }
}

class MemoryDoc {
  constructor(private db: MemoryDb, readonly path: string) {}
  get id(): string {
    return this.path.slice(this.path.lastIndexOf('/') + 1);
  }
  collection(name: string): MemoryQuery {
    return new MemoryQuery(this.db, `${this.path}/${name}`);
  }
  async get(): Promise<MemorySnapshot> {
    return new MemorySnapshot(this, this.db.read(this.path));
  }
  async set(data: Data, options?: { merge?: boolean }): Promise<void> {
    this.db.write(this.path, data, options);
  }
  async update(data: Data): Promise<void> {
    this.db.patch(this.path, data);
  }
  async delete(): Promise<void> {
    this.db.remove(this.path);
  }
}

class MemoryQuery {
  constructor(private db: MemoryDb, private path: string, private filters: [string, unknown, boolean?][] = [], private most = Infinity, private from = '') {}
  doc(id: string = crypto.randomUUID()): MemoryDoc {
    return new MemoryDoc(this.db, `${this.path}/${id}`);
  }
  async add(data: Data): Promise<MemoryDoc> {
    const ref = this.doc();
    await ref.set(data);
    return ref;
  }
  where(field: string, op: string, value: unknown): MemoryQuery {
    if (op === 'array-contains') return new MemoryQuery(this.db, this.path, [...this.filters, [field, value, true]], this.most, this.from);
    if (op !== '==') throw new Error(`The local database has no "${op}" query yet`);
    return new MemoryQuery(this.db, this.path, [...this.filters, [field, value]], this.most, this.from);
  }
  limit(most: number): MemoryQuery {
    return new MemoryQuery(this.db, this.path, this.filters, most, this.from);
  }
  /** Changes when the result would. */
  fingerprint(): string {
    return this.found().map((path) => `${path}@${this.db.version(path)}`).join();
  }
  private found(): string[] {
    return this.db
      .list(this.path)
      .filter((path) => path.slice(this.path.length + 1) >= this.from)
      .filter((path) => this.filters.every(([field, value, inside]) => {
        const stored = this.db.read(path)?.[field];
        return inside ? Array.isArray(stored) && stored.includes(value) : stored === value;
      }))
      .slice(0, this.most);
  }
  /** With orderBy('__name__'): from this id on. */
  startAt(id: string): MemoryQuery {
    return new MemoryQuery(this.db, this.path, this.filters, this.most, id);
  }
  orderBy(field: string): MemoryQuery {
    if (field !== '__name__') throw new Error('The local database orders by document id only');
    return this; // list() is in id order already
  }
  async get() {
    const docs = this.found().map((path) => new MemorySnapshot(new MemoryDoc(this.db, path), this.db.read(path)));
    return { docs, size: docs.length, empty: docs.length === 0 };
  }
}

/** One database per server process: `next dev` reloads modules, a game must survive that. */
export function localDb(): Firestore {
  const holder = globalThis as { __pokerLocalDb?: MemoryDb };
  holder.__pokerLocalDb ??= new MemoryDb();
  return holder.__pokerLocalDb as unknown as Firestore;
}
