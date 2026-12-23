// Simulated lightweight DB client types used by the sample API routes
export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
}

export const pool = {
  async query<T = Record<string, unknown>>(
    _sql: string,
    _params?: unknown[]
  ): Promise<QueryResult<T>> {
    return { rows: [] };
  },
};

export const prisma = {
  user: {
    async findUnique(_args: Record<string, unknown>) {
      return {
        id: "u_1",
        email: "alice@shop.local",
        name: "Alice",
        role: "customer",
        passwordHash: "$2b$10$redacted",
        refreshToken: "rt_redacted",
        salt: "salt_redacted",
      };
    },
    async findMany(_args?: Record<string, unknown>) {
      return [];
    },
    async update(_args: Record<string, unknown>) {
      return { id: "u_1", email: "alice@shop.local", passwordHash: "$2b$10$redacted" };
    },
    async delete(_args: Record<string, unknown>) {
      return { id: "u_1" };
    },
  },
  order: {
    async findUnique(_args: Record<string, unknown>) {
      return { id: "ord_1", userId: "u_1", total: 9900, status: "paid" };
    },
    async findMany(_args?: Record<string, unknown>) {
      return [];
    },
    async create(_args: Record<string, unknown>) {
      return { id: "ord_2", total: 4900, status: "pending" };
    },
    async delete(_args: Record<string, unknown>) {
      return { id: "ord_1" };
    },
  },
  product: {
    async findMany(_args?: Record<string, unknown>) {
      return [{ id: "p_1", name: "Mechanical Keyboard", priceCents: 12900 }];
    },
  },
  async $queryRawUnsafe(_sql: string) {
    return [];
  },
};
