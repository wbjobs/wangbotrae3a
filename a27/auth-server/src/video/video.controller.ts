import { Controller, Post, Body, Get, Param } from '@nestjs/common';
import { VideoService } from './video.service';
import { CreateVideoDto } from './dto/create-video.dto';
import { RequestKeyDto } from './dto/request-key.dto';

@Controller('videos')
export class VideoController {
  constructor(private readonly videoService: VideoService) {}

  @Post()
  async create(@Body() createVideoDto: CreateVideoDto) {
    const video = await this.videoService.create(createVideoDto);
    return {
      success: true,
      data: { videoId: video.videoId, title: video.title },
    };
  }

  @Get()
  async findAll() {
    const videos = await this.videoService.findAll();
    return {
      success: true,
      data: videos.map(v => ({ videoId: v.videoId, title: v.title, createdAt: v.createdAt })),
    };
  }

  @Get(':videoId')
  async findOne(@Param('videoId') videoId: string) {
    const video = await this.videoService.findByVideoId(videoId);
    if (!video) {
      return { success: false, message: '视频不存在' };
    }
    return {
      success: true,
      data: { videoId: video.videoId, title: video.title },
    };
  }

  @Post('request-key')
  async requestKey(@Body() requestKeyDto: RequestKeyDto) {
    try {
      const result = await this.videoService.requestDecryptionKey(
        requestKeyDto.videoId,
        requestKeyDto.deviceFingerprint,
      );
      return { success: true, data: result };
    } catch (error) {
      return { success: false, message: error.message };
    }
  }
}
