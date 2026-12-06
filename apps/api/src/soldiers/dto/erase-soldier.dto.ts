import { IsString } from 'class-validator';

export class EraseSoldierDto {
  @IsString()
  confirm!: string;
}
