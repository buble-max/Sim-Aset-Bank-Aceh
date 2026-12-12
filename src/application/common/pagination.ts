import { z } from "zod";

export const MAX_PAGE_SIZE = 100;

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function buildPaginationSchema(defaultPageSize: number) {
  return z.object({
    page: z.coerce
      .number()
      .int("Parameter page harus bilangan bulat.")
      .min(1, "Parameter page minimal 1.")
      .default(1),
    pageSize: z.coerce
      .number()
      .int("Parameter pageSize harus bilangan bulat.")
      .min(1, "Parameter pageSize minimal 1.")
      .max(MAX_PAGE_SIZE, `Parameter pageSize maksimal ${MAX_PAGE_SIZE}.`)
      .default(defaultPageSize),
  });
}

export function parsePaginationFromUrl(url: URL, defaultPageSize = 20) {
  const raw: Record<string, string | undefined> = {};
  const page = url.searchParams.get("page")?.trim();
  const pageSize = url.searchParams.get("pageSize")?.trim();
  if (page) raw.page = page;
  if (pageSize) raw.pageSize = pageSize;
  return buildPaginationSchema(defaultPageSize).safeParse(raw);
}

export function createPaginationMeta(
  page: number,
  pageSize: number,
  total: number
): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
