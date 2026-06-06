import { Injectable, BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Device } from './device.entity';
import { SmsVerification } from './sms-verification.entity';
import { RegisterDeviceDto } from './dto/register-device.dto';
import { RequestMigrationCodeDto, VerifyMigrationCodeDto } from './dto/migration.dto';
import * as crypto from 'crypto';

const OFFLINE_TOKEN_SECRET = 'DRM_OFFLINE_TOKEN_SECRET_2024';
const CLOCK_SKEW_TOLERANCE_HOURS = 2;
const SMS_CODE_EXPIRY_MINUTES = 10;
const SMS_MAX_ATTEMPTS = 5;

@Injectable()
export class DeviceService {
  constructor(
    @InjectRepository(Device)
    private deviceRepository: Repository<Device>,
    @InjectRepository(SmsVerification)
    private smsRepository: Repository<SmsVerification>,
  ) {}

  async register(registerDeviceDto: RegisterDeviceDto): Promise<Device> {
    const existing = await this.deviceRepository.findOne({
      where: { fingerprint: registerDeviceDto.fingerprint },
    });

    if (existing) {
      existing.lastOnlineAt = new Date();
      existing.lastServerTime = Date.now();
      return this.deviceRepository.save(existing);
    }

    const device = this.deviceRepository.create({
      ...registerDeviceDto,
      lastOnlineAt: new Date(),
      lastServerTime: Date.now(),
    });

    return this.deviceRepository.save(device);
  }

  async findByFingerprint(fingerprint: string): Promise<Device | null> {
    return this.deviceRepository.findOne({ where: { fingerprint } });
  }

  async updateLastOnline(fingerprint: string): Promise<void> {
    const device = await this.deviceRepository.findOne({ where: { fingerprint } });
    if (device) {
      device.lastOnlineAt = new Date();
      device.lastServerTime = Date.now();
      await this.deviceRepository.save(device);
    }
  }

  generateOfflineToken(device: Device): {
    token: string;
    serverTime: number;
    offlineExpiresAt: number;
    gracePeriodHours: number;
  } {
    const serverTime = Date.now();
    const gracePeriodHours = device.offlineGracePeriodHours;
    const offlineExpiresAt = serverTime + (gracePeriodHours * 60 * 60 * 1000);
    
    const payload = {
      deviceId: device.id,
      fingerprint: device.fingerprint,
      serverTime,
      offlineExpiresAt,
      gracePeriodHours,
    };
    
    const signature = this.signPayload(payload);
    const token = Buffer.from(JSON.stringify({ ...payload, signature })).toString('base64');
    
    return { token, serverTime, offlineExpiresAt, gracePeriodHours };
  }

  private signPayload(payload: any): string {
    const hmac = crypto.createHmac('sha256', OFFLINE_TOKEN_SECRET);
    hmac.update(JSON.stringify(payload));
    return hmac.digest('hex');
  }

  verifyOfflineToken(token: string): {
    valid: boolean;
    payload?: any;
    remainingHours: number;
  } {
    try {
      const decoded = JSON.parse(Buffer.from(token, 'base64').toString('utf-8'));
      const { signature, ...payload } = decoded;
      
      const expectedSignature = this.signPayload(payload);
      if (signature !== expectedSignature) {
        return { valid: false, remainingHours: 0 };
      }
      
      const now = Date.now();
      const clockSkew = Math.abs(now - payload.serverTime) / (1000 * 60 * 60);
      
      if (clockSkew > CLOCK_SKEW_TOLERANCE_HOURS) {
        return { valid: false, remainingHours: 0 };
      }
      
      const remainingMs = payload.offlineExpiresAt - now;
      const remainingHours = remainingMs / (1000 * 60 * 60);
      
      return {
        valid: remainingHours > 0,
        payload,
        remainingHours: Math.max(0, Math.round(remainingHours)),
      };
    } catch {
      return { valid: false, remainingHours: 0 };
    }
  }

  async checkOfflineGracePeriod(fingerprint: string): Promise<{ 
    valid: boolean; 
    remainingHours: number;
    serverTime: number;
    offlineExpiresAt: number;
    offlineToken: string;
  }> {
    const device = await this.deviceRepository.findOne({ where: { fingerprint } });
    if (!device || !device.lastOnlineAt) {
      return { 
        valid: false, remainingHours: 0,
        serverTime: Date.now(), offlineExpiresAt: 0, offlineToken: '',
      };
    }

    const offlineInfo = this.generateOfflineToken(device);
    device.offlineToken = offlineInfo.token;
    await this.deviceRepository.save(device);

    const now = Date.now();
    const lastOnline = new Date(device.lastOnlineAt).getTime();
    const hoursSinceOnline = (now - lastOnline) / (1000 * 60 * 60);
    const remainingHours = device.offlineGracePeriodHours - hoursSinceOnline;

    return {
      valid: remainingHours > 0,
      remainingHours: Math.max(0, Math.round(remainingHours)),
      serverTime: offlineInfo.serverTime,
      offlineExpiresAt: offlineInfo.offlineExpiresAt,
      offlineToken: offlineInfo.token,
    };
  }

  validateOfflineTokenLocally(token: string): boolean {
    return this.verifyOfflineToken(token).valid;
  }

  async requestMigrationCode(dto: RequestMigrationCodeDto): Promise<{ success: boolean; message: string }> {
    const oldDevice = await this.deviceRepository.findOne({
      where: { fingerprint: dto.oldDeviceFingerprint, isActive: true },
    });

    if (!oldDevice) {
      throw new NotFoundException('旧设备未找到或已失效');
    }

    const recentCodes = await this.smsRepository.count({
      where: {
        phoneNumber: dto.phoneNumber,
        isMigrationRequest: true,
        createdAt: new Date(Date.now() - 60 * 60 * 1000) as any,
      },
    });

    if (recentCodes >= 3) {
      throw new BadRequestException('验证码请求过于频繁，请1小时后重试');
    }

    const code = this.generateSmsCode();
    const expiresAt = new Date(Date.now() + SMS_CODE_EXPIRY_MINUTES * 60 * 1000);

    const verification = this.smsRepository.create({
      phoneNumber: dto.phoneNumber,
      code,
      expiresAt,
      targetDeviceFingerprint: dto.newDeviceFingerprint,
      oldDeviceFingerprint: dto.oldDeviceFingerprint,
      isMigrationRequest: true,
    });

    await this.smsRepository.save(verification);

    console.log(`[SMS] 设备迁移验证码: ${code} -> ${dto.phoneNumber}`);

    return {
      success: true,
      message: '验证码已发送',
    };
  }

  async verifyMigrationCode(dto: VerifyMigrationCodeDto): Promise<{
    success: boolean;
    message: string;
    newDeviceId?: string;
  }> {
    const verification = await this.smsRepository.findOne({
      where: {
        phoneNumber: dto.phoneNumber,
        oldDeviceFingerprint: dto.oldDeviceFingerprint,
        targetDeviceFingerprint: dto.newDeviceFingerprint,
        isUsed: false,
        isMigrationRequest: true,
      },
      order: { createdAt: 'DESC' },
    });

    if (!verification) {
      throw new NotFoundException('验证码记录未找到');
    }

    if (verification.attemptCount >= SMS_MAX_ATTEMPTS) {
      throw new UnauthorizedException('验证码尝试次数已用完，请重新获取');
    }

    verification.attemptCount++;
    await this.smsRepository.save(verification);

    if (new Date() > verification.expiresAt) {
      throw new UnauthorizedException('验证码已过期');
    }

    if (verification.code !== dto.code) {
      throw new UnauthorizedException('验证码错误');
    }

    verification.isUsed = true;
    await this.smsRepository.save(verification);

    const oldDevice = await this.deviceRepository.findOne({
      where: { fingerprint: dto.oldDeviceFingerprint },
    });

    if (oldDevice) {
      oldDevice.isActive = false;
      oldDevice.offlineToken = '';
      await this.deviceRepository.save(oldDevice);
    }

    let newDevice = await this.deviceRepository.findOne({
      where: { fingerprint: dto.newDeviceFingerprint },
    });

    if (!newDevice) {
      newDevice = this.deviceRepository.create({
        fingerprint: dto.newDeviceFingerprint,
        deviceName: `迁移设备-${Date.now()}`,
        os: oldDevice?.os || 'Unknown',
        phoneNumber: dto.phoneNumber,
        isVerified: true,
        lastOnlineAt: new Date(),
        lastServerTime: Date.now(),
        offlineGracePeriodHours: oldDevice?.offlineGracePeriodHours || 72,
      });
    } else {
      newDevice.isVerified = true;
      newDevice.phoneNumber = dto.phoneNumber;
      newDevice.lastOnlineAt = new Date();
      newDevice.lastServerTime = Date.now();
      newDevice.isActive = true;
    }

    const savedDevice = await this.deviceRepository.save(newDevice);

    return {
      success: true,
      message: '设备迁移成功，旧设备授权已撤销',
      newDeviceId: savedDevice.id,
    };
  }

  async forceResetBinding(
    oldDeviceFingerprint: string,
    adminSecret: string,
  ): Promise<{ success: boolean; message: string }> {
    if (adminSecret !== 'DRM_ADMIN_SECRET_2024') {
      throw new UnauthorizedException('管理员密钥无效');
    }

    const oldDevice = await this.deviceRepository.findOne({
      where: { fingerprint: oldDeviceFingerprint },
    });

    if (!oldDevice) {
      throw new NotFoundException('设备未找到');
    }

    oldDevice.isActive = false;
    oldDevice.offlineToken = '';
    await this.deviceRepository.save(oldDevice);

    return {
      success: true,
      message: '设备授权绑定已强制重置',
    };
  }

  private generateSmsCode(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  async findAll(): Promise<Device[]> {
    return this.deviceRepository.find();
  }
}
