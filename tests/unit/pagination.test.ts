import { describe, expect, test } from "bun:test";
import {
  createPaginationMeta,
  MAX_PAGE_SIZE,
  parsePaginationFromUrl,
} from "@/application/common/pagination";

describe("Server-side Pagination Helper (max pageSize 100)", () => {
  test("parses default page & pageSize and valid custom bounds", () => {
    expect(MAX_PAGE_SIZE).toBe(100);

    const def = parsePaginationFromUrl(new URL("http://localhost/api/assets"), 20);
    expect(def.success).toBe(true);
    if (def.success) {
      expect(def.data).toEqual({ page: 1, pageSize: 20 });
    }

    const valid = parsePaginationFromUrl(
      new URL("http://localhost/api/assets?page=3&pageSize=100"),
      20
    );
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data).toEqual({ page: 3, pageSize: 100 });
    }
  });

  test("rejects pageSize > 100, page <= 0, and non-integer inputs", () => {
    expect(
      parsePaginationFromUrl(new URL("http://localhost/api/assets?pageSize=101")).success
    ).toBe(false);
    expect(
      parsePaginationFromUrl(new URL("http://localhost/api/assets?page=0")).success
    ).toBe(false);
    expect(
      parsePaginationFromUrl(new URL("http://localhost/api/assets?page=-2")).success
    ).toBe(false);
    expect(
      parsePaginationFromUrl(new URL("http://localhost/api/assets?pageSize=abc")).success
    ).toBe(false);
  });

  test("computes totalPages accurately including empty dataset", () => {
    expect(createPaginationMeta(1, 10, 0)).toEqual({
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 1,
    });
    expect(createPaginationMeta(2, 10, 26)).toEqual({
      page: 2,
      pageSize: 10,
      total: 26,
      totalPages: 3,
    });
  });
});
