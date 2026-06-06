import { Injectable, UnauthorizedException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Video, VideoAuthorization } from './video.entity';
import { CreateVideoDto } from './dto/create-video.dto';
import { DeviceService } from '../device/device.service';
import * as crypto from 'crypto';

@Injectable()
export class VideoService {
  constructor(
    @InjectRepository(Video)
    private videoRepository: Repository<Video>,
    @InjectRepository(VideoAuthorization)
    private authorizationRepository: Repository<VideoAuthorization>,
    private deviceService: DeviceService,
  ) {}

  async create(createVideoDto: CreateVideoDto): Promise<Video> {
    const video = this.videoRepository.create(createVideoDto);
    return this.videoRepository.save(video);
  }

  async findAll(): Promise<Video[]> {
    return this.videoRepository.find({ where: { isActive: true } });
  }

  async findByVideoId(videoId: string): Promise<Video | null> {
    return this.videoRepository.findOne({ where: { videoId, isActive: true } });
  }

  async requestDecryptionKey(
    videoId: string,
    deviceFingerprint: string,
  ): Promise<{
    key: string;
    iv: string;
    token: string;
    offlineValid: boolean;
    remainingHours: number;
    serverTime: number;
    offlineExpiresAt: number;
    offlineToken: string;
  }> {
    const device = await this.deviceService.findByFingerprint(deviceFingerprint);
    if (!device) {
      throw new UnauthorizedException('设备未注册');
    }

    const video = await this.videoRepository.findOne({ where: { videoId, isActive: true } });
    if (!video) {
      throw new NotFoundException('视频不存在');
    }

    const offlineStatus = await this.deviceService.checkOfflineGracePeriod(deviceFingerprint);
    if (!offlineStatus.valid) {
      throw new UnauthorizedException('离线宽限期已过，请重新连接网络');
    }

    let authorization = await this.authorizationRepository.findOne({
      where: { videoId, deviceId: device.id, isValid: true },
    });

    if (!authorization) {
      authorization = this.authorizationRepository.create({
        videoId,
        deviceId: device.id,
        authorizedAt: new Date(),
        isValid: true,
      });
      await this.authorizationRepository.save(authorization);
    }

    await this.deviceService.updateLastOnline(deviceFingerprint);

    const token = this.generateAuthToken(device.id, videoId);

    return {
      key: video.encryptionKey,
      iv: video.encryptionIv,
      token,
      offlineValid: offlineStatus.valid,
      remainingHours: offlineStatus.remainingHours,
      serverTime: offlineStatus.serverTime,
      offlineExpiresAt: offlineStatus.offlineExpiresAt,
      offlineToken: offlineStatus.offlineToken,
    };
  }

  private generateAuthToken(deviceId: string, videoId: string): string {
    const payload = `${deviceId}:${videoId}:${Date.now()}`;
    return crypto.createHash('sha256').update(payload + 'DRM_SECRET_SALT').digest('hex');
  }

  async validatePlayback(deviceFingerprint: string, videoId: string): Promise<boolean> {
    const device = await this.deviceService.findByFingerprint(deviceFingerprint);
    if (!device) return false;

    const auth = await this.authorizationRepository.findOne({
      where: { videoId, deviceId: device.id, isValid: true },
    });

    return !!auth;
  }
}
