import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import mysql, { Pool, PoolConnection } from 'mysql2/promise';

export interface DatabaseClient {
  query(sql: string, params?: unknown[]): Promise<any>;
  transaction<T>(fn: (trx: DatabaseClient) => Promise<T>): Promise<T>;
}

@Injectable()
export class DatabaseService implements DatabaseClient, OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;

  constructor() {
    this.pool = mysql.createPool({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'writeoutreach',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'writeoutreach',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 15000,
      charset: 'utf8mb4',
    });
  }

  async onModuleInit(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS outreach_generations (
        id CHAR(36) PRIMARY KEY,
        user_id VARCHAR(128) NOT NULL,
        lead_name VARCHAR(255) NOT NULL,
        company VARCHAR(255) NOT NULL,
        role VARCHAR(255) NOT NULL,
        value_proposition TEXT NOT NULL,
        initial_tone VARCHAR(80) NOT NULL,
        recommended_channel VARCHAR(20) NOT NULL,
        selected_channel VARCHAR(20) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_generation_user_created (user_id, created_at),
        INDEX idx_generation_company (company),
        INDEX idx_generation_lead (lead_name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS outreach_message_revisions (
        id CHAR(36) PRIMARY KEY,
        generation_id CHAR(36) NOT NULL,
        channel VARCHAR(20) NOT NULL,
        version_number INT NOT NULL,
        tone VARCHAR(80) NOT NULL,
        content JSON NOT NULL,
        action_type VARCHAR(30) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_revision_version (generation_id, channel, version_number),
        INDEX idx_revision_generation (generation_id, created_at),
        CONSTRAINT fk_revision_generation FOREIGN KEY (generation_id)
          REFERENCES outreach_generations(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  }

  async query(sql: string, params: unknown[] = []): Promise<any> {
    const [rows] = await this.pool.execute(sql, params as any[]);
    return rows;
  }

  async transaction<T>(fn: (trx: DatabaseClient) => Promise<T>): Promise<T> {
    const connection: PoolConnection = await this.pool.getConnection();
    const trx: DatabaseClient = {
      query: async (sql, params = []) => {
        const [rows] = await connection.execute(sql, params as any[]);
        return rows;
      },
      transaction: async nested => nested(trx),
    };
    try {
      await connection.beginTransaction();
      const result = await fn(trx);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
