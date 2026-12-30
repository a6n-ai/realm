import { UpdatableRepository } from "@foundry/database";
import { asc, eq } from "drizzle-orm";
import { db, type Db } from "@/db/d1/client";
import { users } from "@/db/d1/schema";

export type UserRow = typeof users.$inferSelect;

export class UsersRepository extends UpdatableRepository<typeof users, Db, string> {
  async findAll(): Promise<UserRow[]> {
    return this.db.select().from(users).orderBy(asc(users.createdAt));
  }

  async findByEmail(email: string): Promise<{ id: string } | null> {
    const [row] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    return row ?? null;
  }
}

export const usersRepository = new UsersRepository(db, users, users.publicId, users.id);
