export const getHealthResponse = (databaseReady) => ({
  statusCode: databaseReady ? 200 : 503,
  body: {
    status: databaseReady ? "ok" : "unavailable",
    database: databaseReady ? "connected" : "disconnected",
  },
});
