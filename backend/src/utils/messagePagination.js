const MAX_PAGE_SIZE = 100;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

export const createMessageCursor = (message) =>
  Buffer.from(
    JSON.stringify({
      createdAt: new Date(message.createdAt).toISOString(),
      id: String(message._id),
    }),
  ).toString("base64url");

export const parseMessagePagination = (limit, cursor) => {
  const pageSize = Number(limit);

  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    return { error: `limit phải là số nguyên từ 1 đến ${MAX_PAGE_SIZE}` };
  }

  if (cursor === undefined || cursor === "") {
    return { pageSize, cursor: null };
  }

  if (typeof cursor !== "string") {
    return { error: "cursor không hợp lệ" };
  }

  let decoded;
  try {
    decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return { error: "cursor không hợp lệ" };
  }

  const cursorDate = new Date(decoded?.createdAt);
  if (
    Number.isNaN(cursorDate.getTime()) ||
    typeof decoded?.id !== "string" ||
    !OBJECT_ID_PATTERN.test(decoded.id)
  ) {
    return { error: "cursor không hợp lệ" };
  }

  return {
    pageSize,
    cursor: { createdAt: cursorDate, id: decoded.id },
  };
};
