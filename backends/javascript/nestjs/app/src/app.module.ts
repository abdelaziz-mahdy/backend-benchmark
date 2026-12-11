import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller.js';
import { NotesModule } from './notes/notes.module.js';
import { dbOptions } from './db.config.js';

@Module({
  imports: [TypeOrmModule.forRoot(dbOptions), NotesModule],
  controllers: [AppController],
})
export class AppModule {}
