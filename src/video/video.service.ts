import {
  Injectable,
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import ffmpeg from 'fluent-ffmpeg';
import * as path from 'path';
import * as fs from 'fs';

export interface JobProgress {
  jobId: string;
  status: 'processing' | 'completed' | 'failed';
  progress: number; // 0-100
  originalFile: string;
  outputFile?: string;
  error?: string;
  startTime: Date;
  endTime?: Date;
}

@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private readonly outputDir = path.join(process.cwd(), 'uploads', 'output');
  private readonly jobs = new Map<string, JobProgress>();

  constructor() {
    // Set FFmpeg binary path for cross-platform compatibility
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

    // Set FFprobe binary path
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const ffprobeInstaller = require('@ffprobe-installer/ffprobe');
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument
      ffmpeg.setFfprobePath(ffprobeInstaller.path);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      this.logger.log(`FFprobe binary set to: ${ffprobeInstaller.path}`);
    } catch {
      this.logger.warn(
        'FFprobe installer not found, file probing will be limited',
      );
    }

    // Ensure output directory exists
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  // Generate unique job ID
  private generateJobId(): string {
    return `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  // Start background transcoding job
  startTranscodeJob(inputPath: string, originalName: string): Promise<string> {
    const jobId = this.generateJobId();
    const outputFileName = `${path.parse(originalName).name}_h265.mp4`;

    // Initialize job progress
    this.jobs.set(jobId, {
      jobId,
      status: 'processing',
      progress: 0,
      originalFile: originalName,
      outputFile: outputFileName,
      startTime: new Date(),
    });

    // Start transcoding in background (don't await)
    void this.transcodeToH265Mp4Background(inputPath, originalName, jobId);

    return Promise.resolve(jobId);
  }

  // Get job progress
  getJobProgress(jobId: string): JobProgress | null {
    return this.jobs.get(jobId) || null;
  }

  // Background transcoding with progress tracking
  private async transcodeToH265Mp4Background(
    inputPath: string,
    originalName: string,
    jobId: string,
  ): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    const outputFileName = `${path.parse(originalName).name}_h265.mp4`;
    const outputPath = path.join(this.outputDir, outputFileName);

    this.logger.log(
      `Starting background transcoding job ${jobId}: ${inputPath} -> ${outputPath}`,
    );

    try {
      this.validateInputFile(inputPath);

      // Try to probe the input file to understand its format (optional)
      try {
        await this.probeInputFile(inputPath);
      } catch (error) {
        this.logger.warn(
          `Could not probe input file: ${(error as Error).message}. Proceeding without metadata.`,
        );
      }

      await new Promise<void>((resolve, reject) => {
        const startTime = Date.now();

        ffmpeg(inputPath)
          // Enhanced H.265 settings for 4K quality preservation
          .videoCodec('libx265')
          .outputOptions([
            '-preset medium',
            '-crf 18', // Very high quality (18 = near lossless for 4K)
            '-tag:v hvc1', // Apple/Safari compatibility
            '-pix_fmt yuv420p', // Standard compatibility format
            '-profile:v main', // H.265 main profile
            '-level:v 5.1', // High level for 4K support
            // Try without 360 filter first to see if that's the issue
            // '-vf', 'v360=input=dfisheye:output=equirect:ih_fov=190:iv_fov=190',
            // Simplified encoding settings for better compatibility
            '-x265-params',
            'crf=18:preset=medium',
          ])
          .audioCodec('aac') // Keep audio with good quality
          .audioBitrate('128k')
          .output(outputPath)
          .on('start', (commandLine) => {
            this.logger.log(`FFmpeg command for job ${jobId}: ${commandLine}`);
            this.updateJobProgress(jobId, 5, 'processing');
          })
          .on('codecData', (data) => {
            this.logger.log(
              `Input video for job ${jobId} - Format: ${data.format || 'unknown'}, Duration: ${data.duration || 'unknown'}`,
            );
            this.updateJobProgress(jobId, 10, 'processing');
          })
          .on('progress', (progress) => {
            // Map FFmpeg progress to percentage (10% to 95%)
            const percentage = Math.min(
              Math.max(10 + (progress.percent || 0) * 0.85, 10),
              95,
            );
            this.updateJobProgress(jobId, Math.round(percentage), 'processing');

            if (progress.percent && progress.percent > 0) {
              this.logger.log(
                `Job ${jobId} progress: ${Math.round(progress.percent)}%`,
              );
            }
          })
          .on('stderr', (stderrLine) => {
            // Log FFmpeg stderr for debugging
            this.logger.debug(`FFmpeg stderr (${jobId}): ${stderrLine}`);
          })
          .on('end', () => {
            const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);

            if (fs.existsSync(outputPath)) {
              const outputStats = fs.statSync(outputPath);
              const outputSizeMB = (outputStats.size / (1024 * 1024)).toFixed(
                2,
              );

              this.logger.log(
                `Job ${jobId} completed in ${totalTime}s: ${outputPath}`,
              );
              this.logger.log(`Output file size: ${outputSizeMB} MB`);

              this.updateJobProgress(jobId, 100, 'completed');

              const completedJob = this.jobs.get(jobId);
              if (completedJob) {
                completedJob.endTime = new Date();
              }
            }

            this.cleanupFile(inputPath);
            resolve();
          })
          .on('error', (err, stdout, stderr) => {
            const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);

            // Enhanced error logging
            this.logger.error(
              `Job ${jobId} failed after ${totalTime}s: ${err.message}`,
            );

            if (stderr) {
              this.logger.error(`FFmpeg stderr (${jobId}): ${stderr}`);
            }

            if (stdout) {
              this.logger.error(`FFmpeg stdout (${jobId}): ${stdout}`);
            }

            // More detailed error message
            const detailedError = stderr
              ? `FFmpeg error: ${err.message}\nDetails: ${stderr}`
              : `FFmpeg error: ${err.message}`;

            this.updateJobProgress(jobId, 0, 'failed', detailedError);

            const failedJob = this.jobs.get(jobId);
            if (failedJob) {
              failedJob.endTime = new Date();
            }

            this.cleanupFile(inputPath);
            this.cleanupFile(outputPath);
            reject(new InternalServerErrorException(detailedError));
          })
          .run();
      });
    } catch (error) {
      this.logger.error(
        `Job ${jobId} validation failed: ${(error as Error).message}`,
      );
      this.updateJobProgress(jobId, 0, 'failed', (error as Error).message);

      const failedJob = this.jobs.get(jobId);
      if (failedJob) {
        failedJob.endTime = new Date();
      }

      this.cleanupFile(inputPath);
    }
  }

  private updateJobProgress(
    jobId: string,
    progress: number,
    status: JobProgress['status'],
    error?: string,
  ): void {
    const job = this.jobs.get(jobId);
    if (job) {
      job.progress = progress;
      job.status = status;
      if (error) job.error = error;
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
    this.logger.log(`File size: ${(stats.size / (1024 * 1024)).toFixed(2)} MB`);
  }

  // Probe input file to understand its properties
  private async probeInputFile(inputPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      ffmpeg.ffprobe(inputPath, (err, metadata) => {
        if (err) {
          this.logger.error(
            `Failed to probe input file: ${(err as Error).message}`,
          );
          reject(new Error(`Probe failed: ${(err as Error).message}`));
          return;
        }

        this.logger.log('Input file metadata:');
        if (metadata.format) {
          this.logger.log(`Format: ${metadata.format.format_name}`);
          this.logger.log(`Duration: ${metadata.format.duration} seconds`);
          this.logger.log(`Size: ${metadata.format.size} bytes`);
        }

        if (metadata.streams) {
          metadata.streams.forEach((stream, index) => {
            if (stream.codec_type === 'video') {
              this.logger.log(`Video stream ${index}:`);
              this.logger.log(`  Codec: ${stream.codec_name}`);
              this.logger.log(`  Resolution: ${stream.width}x${stream.height}`);
              this.logger.log(`  Frame rate: ${stream.r_frame_rate}`);
              this.logger.log(`  Pixel format: ${stream.pix_fmt}`);
            } else if (stream.codec_type === 'audio') {
              this.logger.log(`Audio stream ${index}:`);
              this.logger.log(`  Codec: ${stream.codec_name}`);
              this.logger.log(`  Sample rate: ${stream.sample_rate}`);
              this.logger.log(`  Channels: ${stream.channels}`);
            }
          });
        }

        resolve();
      });
    });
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

  // Get all jobs (for debugging/monitoring)
  getAllJobs(): JobProgress[] {
    return Array.from(this.jobs.values());
  }

  // Clean up old completed jobs (call periodically to prevent memory leaks)
  cleanupOldJobs(olderThanHours: number = 24): void {
    const cutoffTime = new Date(Date.now() - olderThanHours * 60 * 60 * 1000);

    for (const [jobId, job] of this.jobs.entries()) {
      if (job.endTime && job.endTime < cutoffTime) {
        this.jobs.delete(jobId);
        this.logger.log(`Cleaned up old job: ${jobId}`);
      }
    }
  }
}
