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
import { VideoService } from './video.service';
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
      `Received file: ${file.originalname}, size: ${file.size} bytes`,
    );

    try {
      const outputPath = await this.videoService.transcodeToH265Mp4(
        file.path,
        file.originalname,
      );

      const outputFileName = path.basename(outputPath);

      return {
        message: 'Video transcoded successfully',
        originalFile: file.originalname,
        outputFile: outputFileName,
        downloadUrl: `/video/download/${outputFileName}`,
        videoUrl: `/uploads/output/${outputFileName}`, // Direct static URL for video playback
      };
    } catch (error) {
      this.logger.error(`Transcoding failed: ${(error as Error).message}`);
      throw error;
    }
  }

  @Get('download/:filename')
  downloadFile(@Param('filename') filename: string, @Res() res: Response) {
    const filePath = this.videoService.getOutputFilePath(filename);

    if (!this.videoService.fileExists(filePath)) {
      throw new NotFoundException('File not found');
    }

    this.logger.log(`Downloading file: ${filename}`);

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const fileStream = fs.createReadStream(filePath);
    fileStream.pipe(res);
  }

  @Get('health')
  getHealth() {
    return {
      status: 'OK',
      service: 'Video 360 Transcoding Service',
      timestamp: new Date().toISOString(),
    };
  }
}
