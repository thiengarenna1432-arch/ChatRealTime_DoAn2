const MAX_PAGE_SIZE = 100;

export const parseMessagePagination = (limit, cursor) => {
  const pageSize = Number(limit);

  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    return { error: `limit phải là số nguyên từ 1 đến ${MAX_PAGE_SIZE}` };
  }

  if (cursor === undefined || cursor === "") {
    return { pageSize, cursorDate: null };
  }

  if (typeof cursor !== "string") {
    return { error: "cursor không hợp lệ" };
  }

  const cursorDate = new Date(cursor);
  if (Number.isNaN(cursorDate.getTime())) {
    return { error: "cursor không hợp lệ" };
  }

  return { pageSize, cursorDate };
};
