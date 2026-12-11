import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { NotesService } from './notes.service.js';
import { CreateNoteDto } from './create-note.dto.js';
import { Note } from './note.entity.js';

const intParam = (value: string | undefined, fallback: number): number => {
  const n = parseInt(value ?? '', 10);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

@Controller('notes')
export class NotesController {
  constructor(private readonly notes: NotesService) {}

  @Post()
  create(@Body() dto: CreateNoteDto): Promise<Note> {
    return this.notes.create(dto);
  }

  @Get()
  list(@Query('limit') limit?: string, @Query('offset') offset?: string): Promise<Note[]> {
    return this.notes.list(intParam(limit, 20), intParam(offset, 0));
  }

  @Get(':id')
  async get(@Param('id') id: string): Promise<Note> {
    const n = parseInt(id, 10);
    const note = Number.isInteger(n) ? await this.notes.get(n) : null;
    if (!note) throw new NotFoundException();
    return note;
  }
}
