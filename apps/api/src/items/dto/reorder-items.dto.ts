import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsOptional, IsString } from 'class-validator';

/** The whole list in its new order (every item of the battalion, inactive ones too), or `reset` for category-then-name. */
export class ReorderItemsDto {
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  ids?: string[];

  @IsOptional()
  @IsBoolean()
  reset?: boolean;
}
