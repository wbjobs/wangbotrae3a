import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Video, VideoAuthorization } from './video.entity';
import { VideoService } from './video.service';
import { VideoController } from './video.controller';
import { DeviceModule } from '../device/device.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Video, VideoAuthorization]),
    DeviceModule,
  ],
  controllers: [VideoController],
  providers: [VideoService],
  exports: [VideoService],
})
export class VideoModule {}
