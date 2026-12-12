import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Note } from './note.entity.js';
import { CreateNoteDto } from './create-note.dto.js';

@Injectable()
export class NotesService {
  constructor(@InjectRepository(Note) private readonly notes: Repository<Note>) {}

  create(dto: CreateNoteDto): Promise<Note> {
    return this.notes.save(this.notes.create({ title: dto.title, content: dto.content }));
  }

  list(limit: number, offset: number): Promise<Note[]> {
    return this.notes.find({ order: { id: 'ASC' }, take: limit, skip: offset });
  }

  get(id: number): Promise<Note | null> {
    return this.notes.findOneBy({ id });
  }
}
