import { IsBoolean } from 'class-validator';

export class SetInstanceStockDto {
  @IsBoolean()
  inStock!: boolean;
}
