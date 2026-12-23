import express from "express";
import cors from "cors";
import { authRouter } from "./routes/auth";
import { usersRouter } from "./routes/users";
import { ordersRouter } from "./routes/orders";
import { adminRouter } from "./routes/admin";
import { config } from "../config";

const app = express();

// Insecure CORS: wildcard origin combined with credentials
app.use(cors({ origin: "*", credentials: true }));
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "vulnerable-shop-api" });
});

app.use("/api/auth", authRouter);
app.use("/api/users", usersRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/admin", adminRouter);

export { app };

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`Vulnerable Shop API listening on :${config.port}`);
  });
}
