import express from "express";
import cors from "cors";
import helmet from "helmet";
import { apiLimiter, requireAuth, requireAdmin } from "./middleware/auth";
import { authRouter } from "./routes/auth";
import { usersRouter } from "./routes/users";
import { ordersRouter } from "./routes/orders";
import { adminRouter } from "./routes/admin";
import { config } from "../config";

const app = express();

app.use(helmet());
app.use(cors({ origin: config.allowedOrigins, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(apiLimiter);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "hardened-shop-api" });
});

app.use("/api/auth", authRouter);
app.use("/api/users", requireAuth, usersRouter);
app.use("/api/orders", requireAuth, ordersRouter);
app.use("/api/admin", requireAuth, requireAdmin, adminRouter);

export { app };

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`Hardened Shop API listening on :${config.port}`);
  });
}
