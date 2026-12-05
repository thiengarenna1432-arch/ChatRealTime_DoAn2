export const getAllowedOrigins = (clientUrl = process.env.CLIENT_URL) =>
  [clientUrl, "http://localhost:5173", "http://127.0.0.1:5173"].filter(Boolean);

export const createCorsOriginCallback = (allowedOrigins = getAllowedOrigins()) =>
  (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Không được phép truy cập CORS"));
  };
