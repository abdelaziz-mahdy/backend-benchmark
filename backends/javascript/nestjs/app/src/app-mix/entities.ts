import { Column, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

// The app_mix tables. The benchmark's database init script creates and fills
// them (bench/sql/app_schema.sql), so there is no migration for them here.

@Entity('app_user')
export class AppUser {
  @PrimaryColumn('integer')
  id: number;

  @Column('text')
  name: string;

  @Column('text')
  email: string;

  @Column('text')
  bio: string;
}

@Entity('post')
export class Post {
  // bigserial; dbOptions.parseInt8 makes TypeORM hand it back as a number.
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column('integer')
  user_id: number;

  @Column('text')
  title: string;

  @Column('text')
  body: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  created_at: Date;
}
