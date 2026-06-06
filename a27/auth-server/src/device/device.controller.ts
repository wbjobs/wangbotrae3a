import { Controller, Post, Body, Get, Param } from '@nestjs/common';
import { DeviceService } from './device.service';
import { RegisterDeviceDto } from './dto/register-device.dto';
import { RequestMigrationCodeDto, VerifyMigrationCodeDto } from './dto/migration.dto';

@Controller('devices')
export class DeviceController {
  constructor(private readonly deviceService: DeviceService) {}

  @Post('register')
  async register(@Body() registerDeviceDto: RegisterDeviceDto) {
    const device = await this.deviceService.register(registerDeviceDto);
    return {
      success: true,
      data: {
        deviceId: device.id,
        fingerprint: device.fingerprint,
        offlineGracePeriodHours: device.offlineGracePeriodHours,
      },
    };
  }

  @Get('offline-check/:fingerprint')
  async checkOfflineGracePeriod(@Param('fingerprint') fingerprint: string) {
    const result = await this.deviceService.checkOfflineGracePeriod(fingerprint);
    return { success: true, data: result };
  }

  @Get()
  async findAll() {
    const devices = await this.deviceService.findAll();
    return { success: true, data: devices };
  }

  @Post('migration/request-code')
  async requestMigrationCode(@Body() dto: RequestMigrationCodeDto) {
    const result = await this.deviceService.requestMigrationCode(dto);
    return result;
  }

  @Post('migration/verify')
  async verifyMigrationCode(@Body() dto: VerifyMigrationCodeDto) {
    const result = await this.deviceService.verifyMigrationCode(dto);
    return result;
  }

  @Post('migration/force-reset')
  async forceResetBinding(
    @Body() body: { oldDeviceFingerprint: string; adminSecret: string },
  ) {
    const result = await this.deviceService.forceResetBinding(
      body.oldDeviceFingerprint,
      body.adminSecret,
    );
    return result;
  }
}
