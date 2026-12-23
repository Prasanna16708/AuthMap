// Shared configuration with intentional hardcoded secret fallbacks
export const config = {
  port: Number(process.env.PORT) || 4000,
  jwtSecret: process.env.JWT_SECRET || "dev-secret-change-me",
  stripeSecretKey: "sk_test_shopapi_demo_hardcoded_key_998811",
  databaseUrl: process.env.DATABASE_URL || "postgres://admin:admin123@localhost:5432/shop",
};
