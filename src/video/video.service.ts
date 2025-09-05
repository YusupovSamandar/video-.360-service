import {
  Injectable,
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import ffmpeg from 'fluent-ffmpeg';
import * as path from 'path';
import * as fs from 'fs';

@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private readonly outputDir = path.join(process.cwd(), 'uploads', 'output');

  constructor() {
    // Set FFmpeg binary path for cross-platform compatibility (AWS, Docker, etc.)
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument
      ffmpeg.setFfmpegPath(ffmpegInstaller.path);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      this.logger.log(`FFmpeg binary set to: ${ffmpegInstaller.path}`);
    } catch {
      this.logger.warn(
        'FFmpeg installer not found, using system FFmpeg (if available)',
      );
    }
    // Ensure output directory exists
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  async transcodeToH265Mp4(
    inputPath: string,
    originalName: string,
  ): Promise<string> {
    const outputFileName = `${path.parse(originalName).name}_h265.mp4`;
    const outputPath = path.join(this.outputDir, outputFileName);

    this.logger.log(`Starting transcoding: ${inputPath} -> ${outputPath}`);

    // Log input file details
    const inputStats = fs.statSync(inputPath);
    this.logger.log(
      `Input file size: ${(inputStats.size / (1024 * 1024)).toFixed(2)} MB`,
    );

    try {
      this.validateInputFile(inputPath);

      return new Promise((resolve, reject) => {
        const startTime = Date.now();

        ffmpeg(inputPath)
          // High-quality H.265 settings - maximum quality preservation
          .videoCodec('libx265')
          .outputOptions([
            '-preset slow', // Better compression, slower encoding
            '-crf 18', // Very high quality (lower = better quality)
            '-tag:v hvc1', // Apple/Safari compatibility
            '-pix_fmt yuv420p', // Standard pixel format
            '-profile:v main', // H.265 main profile
            '-level:v 5.1', // High level for 4K support
            // Add 360 video filter for proper spherical projection
            '-vf',
            'v360=dfisheye:equirect:ih_fov=190:iv_fov=190',
          ])
          // Remove audio to focus on video quality and reduce size
          .noAudio()
          .output(outputPath)
          .on('start', (commandLine) => {
            this.logger.log(`FFmpeg command: ${commandLine}`);
          })
          .on('codecData', (data) => {
            this.logger.log(
              `Input video detected - Format: ${data.format || 'unknown'}, Duration: ${data.duration || 'unknown'}`,
            );
            if (data.video && typeof data.video === 'object') {
              this.logger.log(`Video stream detected`);
            }
          })
          .on('end', () => {
            const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);

            // Log output file details
            if (fs.existsSync(outputPath)) {
              const outputStats = fs.statSync(outputPath);
              const outputSizeMB = (outputStats.size / (1024 * 1024)).toFixed(
                2,
              );
              const compressionRatio = (
                (1 - outputStats.size / inputStats.size) *
                100
              ).toFixed(1);

              this.logger.log(
                `Transcoding completed in ${totalTime}s: ${outputPath}`,
              );
              this.logger.log(`Output file size: ${outputSizeMB} MB`);
              this.logger.log(
                `Compression ratio: ${compressionRatio}% reduction`,
              );
            }

            // Clean up input file
            this.cleanupFile(inputPath);
            resolve(outputPath);
          })
          .on('error', (err) => {
            const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
            this.logger.error(
              `Transcoding failed after ${totalTime}s: ${err.message}`,
            );
            this.cleanupFile(inputPath);
            this.cleanupFile(outputPath);
            reject(
              new InternalServerErrorException(
                `Transcoding failed: ${err.message}`,
              ),
            );
          })
          .run();
      });
    } catch (error) {
      this.cleanupFile(inputPath);
      throw error;
    }
  }

  private validateInputFile(filePath: string): void {
    if (!fs.existsSync(filePath)) {
      throw new BadRequestException('Input file not found');
    }

    const stats = fs.statSync(filePath);
    if (stats.size === 0) {
      throw new BadRequestException('Input file is empty');
    }

    // Basic validation for .360 file
    const ext = path.extname(filePath).toLowerCase();
    if (ext !== '.360') {
      throw new BadRequestException('Only .360 files are supported');
    }

    this.logger.log(`File validation passed: ${filePath}`);
    this.logger.log(`File extension: ${ext}`);
  }

  private cleanupFile(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        this.logger.log(`Cleaned up file: ${filePath}`);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to cleanup file ${filePath}: ${(error as Error).message}`,
      );
    }
  }

  getOutputFilePath(fileName: string): string {
    return path.join(this.outputDir, fileName);
  }

  fileExists(filePath: string): boolean {
    return fs.existsSync(filePath);
  }
}
