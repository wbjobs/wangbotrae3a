import { IsString, IsNotEmpty } from 'class-validator';

export class RequestKeyDto {
  @IsString()
  @IsNotEmpty()
  videoId: string;

  @IsString()
  @IsNotEmpty()
  deviceFingerprint: string;
}
