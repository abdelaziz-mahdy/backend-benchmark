import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppMixController } from './app-mix.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AppUser, Post } from './entities.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([AppUser, Post]),
    JwtModule.register({
      secret: process.env.JWT_SECRET || '',
      verifyOptions: { algorithms: ['HS256'] },
    }),
  ],
  controllers: [AppMixController],
  providers: [AuthGuard],
})
export class AppMixModule {}
