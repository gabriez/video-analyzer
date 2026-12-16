import type { DataSource, Repository } from "typeorm";

import AppDataSource from "../appDataSource.js";
import { UserEntity } from "../entities/UserEntity.js";

export interface CreateUserInput {
  id: string;
  email: string;
  passwordHash: string;
}

/**
 * TypeORM repository wrapper for `users`.
 */
export class UserRepository {
  private readonly repo: Repository<UserEntity>;

  constructor(dataSource: DataSource = AppDataSource) {
    this.repo = dataSource.getRepository(UserEntity);
  }

  async findById(id: string): Promise<UserEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  async findByEmail(email: string): Promise<UserEntity | null> {
    return this.repo.findOne({ where: { email: email.trim().toLowerCase() } });
  }

  async createUser(input: CreateUserInput): Promise<UserEntity> {
    const entity = this.repo.create({
      id: input.id,
      email: input.email.trim().toLowerCase(),
      passwordHash: input.passwordHash,
    });
    return this.repo.save(entity);
  }
}
