import { IsString, IsNotEmpty, Length, IsPhoneNumber } from 'class-validator';

export class RequestMigrationCodeDto {
  @IsString()
  @IsNotEmpty()
  oldDeviceFingerprint: string;

  @IsString()
  @IsNotEmpty()
  newDeviceFingerprint: string;

  @IsString()
  @IsNotEmpty()
  phoneNumber: string;
}

export class VerifyMigrationCodeDto {
  @IsString()
  @IsNotEmpty()
  oldDeviceFingerprint: string;

  @IsString()
  @IsNotEmpty()
  newDeviceFingerprint: string;

  @IsString()
  @Length(6, 6)
  code: string;

  @IsString()
  @IsNotEmpty()
  phoneNumber: string;
}
