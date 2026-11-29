import { IsUUID } from 'class-validator';

export class AddRasapDto {
  @IsUUID('4', { message: 'מזהה חייל לא חוקי' })
  soldierId!: string;
}
