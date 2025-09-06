import {
  Controller,
  Post,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Res,
  Get,
  Param,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { VideoService, type JobProgress } from './video.service';
import { diskStorage } from 'multer';
import * as path from 'path';
import * as fs from 'fs';

@Controller('video')
export class VideoController {
  private readonly logger = new Logger(VideoController.name);

  constructor(private readonly videoService: VideoService) {}

  @Post('transcode')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads/input',
        filename: (req, file, callback) => {
          // Ensure input directory exists
          const uploadDir = './uploads/input';
          if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
          }

          const uniqueSuffix =
            Date.now() + '-' + Math.round(Math.random() * 1e9);
          callback(null, `${uniqueSuffix}_${file.originalname}`);
        },
      }),
      fileFilter: (req, file, callback) => {
        if (path.extname(file.originalname).toLowerCase() !== '.360') {
          return callback(
            new BadRequestException('Only .360 files are allowed'),
            false,
          );
        }
        callback(null, true);
      },
      limits: {
        fileSize: 5 * 1024 * 1024 * 1024, // 5GB limit
      },
    }),
  )
  async transcodeVideo(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }

    this.logger.log(
      `Received file: ${file.originalname}, size: ${(file.size / (1024 * 1024)).toFixed(2)} MB`,
    );

    try {
      // Start background transcoding job
      const jobId = await this.videoService.startTranscodeJob(
        file.path,
        file.originalname,
      );

      const outputFileName = `${path.parse(file.originalname).name}_h265.mp4`;

      // Return immediately with job ID - user doesn't wait
      return {
        message: 'Video transcoding started successfully',
        status: 'processing',
        jobId: jobId,
        originalFile: file.originalname,
        outputFile: outputFileName,
        progressUrl: `/video/progress/${jobId}`,
        downloadUrl: `/video/download/${outputFileName}`, // Will be available when complete
        videoUrl: `/uploads/output/${outputFileName}`, // Direct static URL for video playback
        estimatedTime: 'Processing time varies based on video size and quality',
      };
    } catch (error) {
      this.logger.error(
        `Failed to start transcoding: ${(error as Error).message}`,
      );
      throw error;
    }
  }

  @Get('progress/:jobId')
  getTranscodingProgress(@Param('jobId') jobId: string) {
    const progress = this.videoService.getJobProgress(jobId);

    if (!progress) {
      throw new NotFoundException('Job not found');
    }

    return {
      jobId: progress.jobId,
      status: progress.status,
      progress: progress.progress,
      originalFile: progress.originalFile,
      outputFile: progress.outputFile,
      error: progress.error,
      startTime: progress.startTime,
      endTime: progress.endTime,
      isComplete: progress.status === 'completed',
      isFailed: progress.status === 'failed',
      downloadUrl:
        progress.status === 'completed'
          ? `/video/download/${progress.outputFile}`
          : null,
      videoUrl:
        progress.status === 'completed'
          ? `/uploads/output/${progress.outputFile}`
          : null,
    };
  }

  @Get('download/:filename')
  downloadFile(@Param('filename') filename: string, @Res() res: Response) {
    const filePath = this.videoService.getOutputFilePath(filename);

    if (!this.videoService.fileExists(filePath)) {
      throw new NotFoundException('File not found or still processing');
    }

    this.logger.log(`Downloading file: ${filename}`);

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const fileStream = fs.createReadStream(filePath);
    fileStream.pipe(res);
  }

  @Get('jobs')
  getAllJobs(): { jobs: JobProgress[]; total: number } {
    return {
      jobs: this.videoService.getAllJobs(),
      total: this.videoService.getAllJobs().length,
    };
  }

  @Get('health')
  getHealth() {
    return {
      status: 'OK',
      service: 'Video 360 Transcoding Service',
      timestamp: new Date().toISOString(),
      features: [
        'Background transcoding',
        'Progress tracking',
        '4K quality preservation',
        'H.265 encoding',
        '360° video support',
        'Direct video playback',
      ],
    };
  }
}
