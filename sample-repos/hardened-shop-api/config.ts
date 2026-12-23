// Environment-driven config with no hardcoded fallback secrets
function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  jwtSecret: requiredEnv("JWT_SECRET"),
  stripeSecretKey: requiredEnv("STRIPE_SECRET_KEY"),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "https://shop.example.com").split(","),
};
