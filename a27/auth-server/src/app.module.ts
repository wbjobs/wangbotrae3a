import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from './auth/auth.module';
import { VideoModule } from './video/video.module';
import { DeviceModule } from './device/device.module';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'sqlite',
      database: 'drm.db',
      entities: [__dirname + '/**/*.entity{.ts,.js}'],
      synchronize: true,
    }),
    JwtModule.register({
      global: true,
      secret: 'DRM_SECRET_KEY_2024',
      signOptions: { expiresIn: '7d' },
    }),
    AuthModule,
    VideoModule,
    DeviceModule,
  ],
})
export class AppModule {}
