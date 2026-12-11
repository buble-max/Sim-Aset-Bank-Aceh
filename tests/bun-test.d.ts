declare module "bun:test" {
  export function describe(name: string, fn: () => void): void;
  export function test(name: string, fn: () => void | Promise<void>, timeout?: number): void;
  export function it(name: string, fn: () => void | Promise<void>, timeout?: number): void;
  export function beforeAll(fn: () => void | Promise<void>, timeout?: number): void;
  export function afterAll(fn: () => void | Promise<void>): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;

  export interface Matchers<T> {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toStrictEqual(expected: unknown): void;
    toContain(expected: unknown): void;
    toMatch(expected: string | RegExp): void;
    toThrow(expected?: string | RegExp | Error): void;
    toBeTruthy(): void;
    toBeFalsy(): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toBeDefined(): void;
    toBeGreaterThan(n: number): void;
    toBeGreaterThanOrEqual(n: number): void;
    toBeLessThan(n: number): void;
    toBeLessThanOrEqual(n: number): void;
    toHaveLength(len: number): void;
    toHaveProperty(path: string, value?: unknown): void;
    not: Matchers<T>;
    rejects: Matchers<T>;
    resolves: Matchers<T>;
  }

  export function expect<T>(actual: T): Matchers<T>;
}

declare module "bun" {
  export class SQL {
    constructor(url: string | { url: string; connectionTimeout?: number; max?: number });
    unsafe(query: string): Promise<unknown[]>;
    close(): Promise<void>;
  }
}

declare const Bun: {
  spawnSync(
    cmd: string[],
    options?: {
      cwd?: string;
      env?: Record<string, string | undefined>;
      stdout?: "pipe" | "inherit";
      stderr?: "pipe" | "inherit";
    }
  ): {
    exitCode: number;
    stdout: Uint8Array;
    stderr: Uint8Array;
  };
};
