import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Controller()
export class AppController {
  constructor(private readonly dataSource: DataSource) {}

  @Get('health')
  async health(): Promise<string> {
    try {
      await this.dataSource.query('SELECT 1 FROM note LIMIT 1');
      return 'ok';
    } catch (err) {
      throw new ServiceUnavailableException(`not ready: ${(err as Error).message}`);
    }
  }

  @Get('no_db_endpoint')
  noDb(): { message: string } {
    return { message: 'No db endpoint' };
  }
}
