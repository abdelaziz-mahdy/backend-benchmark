import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post as PostRoute,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthGuard, type AuthedRequest } from './auth.guard.js';
import { CreatePostDto } from './create-post.dto.js';
import { AppUser, Post } from './entities.js';

// app_mix: a logged-in user's feed, posts and new posts. Every route here
// runs the JWT guard; the notes controller does not.
@Controller()
@UseGuards(AuthGuard)
export class AppMixController {
  constructor(
    @InjectRepository(AppUser) private readonly users: Repository<AppUser>,
    @InjectRepository(Post) private readonly posts: Repository<Post>,
  ) {}

  @Get('feed')
  async feed(@Req() req: AuthedRequest, @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number) {
    if (limit < 1 || limit > 50) throw new BadRequestException('limit must be an integer from 1 to 50');
    const user = await this.users.findOne({ select: { id: true, name: true, bio: true }, where: { id: req.userId } });
    if (!user) throw new NotFoundException('user not found');
    const posts = await this.posts.find({
      select: { id: true, title: true, body: true, created_at: true },
      where: { user_id: user.id },
      order: { created_at: 'DESC', id: 'DESC' },
      take: limit,
    });
    return { user, posts, count: posts.length };
  }

  @Get('posts/:id')
  async get(@Param('id', ParseIntPipe) id: number): Promise<Post> {
    const post = await this.posts.findOneBy({ id });
    if (!post) throw new NotFoundException();
    return post;
  }

  @PostRoute('posts')
  @HttpCode(201)
  async create(@Req() req: AuthedRequest, @Body(new ValidationPipe()) dto: CreatePostDto): Promise<Post> {
    const post = await this.posts.save(this.posts.create({ user_id: req.userId, title: dto.title, body: dto.body }));
    // The id TypeORM reads back from INSERT ... RETURNING skips parseInt8 and
    // arrives as a string; reads come back as numbers.
    post.id = Number(post.id);
    return post;
  }
}
